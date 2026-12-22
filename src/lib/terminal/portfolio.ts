import "server-only";
import { db } from "../db";
import { CHAIN_ID } from "./data";

/**
 * What a wallet holds on Elysium right now: native HYPE plus every ERC-20 balance the RPC provider reports,
 * priced with the Terminal's own on-chain prices. Read-only; nothing is stored.
 */
export interface Asset {
  address: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  /** Balance in whole tokens; null when the token's decimals are unknown. */
  balance: number | null;
  priceUsd: number | null;
  valueUsd: number | null;
  /** Whether the Terminal has indexed at least one pool with this token (so Trade and Add liquidity lead somewhere). */
  hasPool: boolean;
}

export interface Portfolio {
  assets: Asset[];
  /** Sum of the priced assets. */
  totalUsd: number;
  unpriced: number;
  /** Tokens left out because the list was cut at `LIMIT`. */
  truncated: boolean;
  /** Today's priced holdings valued at each past hour's prices, oldest first. Empty when there is nothing to plot. */
  history: { t: string; v: number }[];
  change7d: number | null;
}

const NATIVE = "0x0000000000000000000000000000000000000000";
const LIMIT = 400;
const LN_TICK = Math.log(1.0001);

async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  const url = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.ELYSIUM_RPC_AUTHORIZATION) headers.Authorization = process.env.ELYSIUM_RPC_AUTHORIZATION;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", signal: AbortSignal.timeout(8000) });
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.result === undefined) throw new Error(body.error?.message ?? `${method} failed`);
  return body.result;
}

/** Raw balances by token address (lower case), native HYPE under the zero address. Null when the RPC cannot list tokens. */
async function balances(owner: string): Promise<{ raw: Map<string, bigint>; truncated: boolean } | null> {
  try {
    const raw = new Map<string, bigint>();
    const [native, first] = await Promise.all([
      rpcCall<string>("eth_getBalance", [owner, "latest"]),
      rpcCall<{ tokenBalances: { contractAddress: string; tokenBalance: string | null }[]; pageKey?: string }>("alchemy_getTokenBalances", [owner, "erc20"]),
    ]);
    if (BigInt(native) > 0n) raw.set(NATIVE, BigInt(native));
    let page = first, truncated = false;
    for (let i = 0; ; i++) {
      for (const b of page.tokenBalances) {
        if (!b.tokenBalance) continue;
        const v = BigInt(b.tokenBalance);
        if (v > 0n) raw.set(b.contractAddress.toLowerCase(), v);
      }
      if (!page.pageKey) break;
      if (i >= 3 || raw.size >= LIMIT) { truncated = true; break; }
      page = await rpcCall("alchemy_getTokenBalances", [owner, "erc20", { pageKey: page.pageKey }]);
    }
    return { raw, truncated };
  } catch {
    return null;
  }
}

export async function getPortfolio(owner: string): Promise<Portfolio | null> {
  const got = await balances(owner);
  if (!got) return null;
  const addresses = [...got.raw.keys()].slice(0, LIMIT);
  if (!addresses.length) return { assets: [], totalUsd: 0, unpriced: 0, truncated: false, history: [], change7d: null };
  const sql = await db();
  const rows = await sql<{ address: string; symbol: string | null; name: string | null; decimals: number | null; price: number | null; source_pool: string | null; pools: number | null }[]>`
    SELECT t.address, t.symbol, t.name, t.decimals,
      (pr.usd_x36_per_raw * power(10::numeric, COALESCE(t.decimals, 0)) / 1e36)::float8 AS price, pr.source_pool, ts.pools
    FROM tokens t
    LEFT JOIN token_prices pr ON pr.chain_id = t.chain_id AND pr.token = t.address
    LEFT JOIN token_stats ts ON ts.chain_id = t.chain_id AND ts.token = t.address
    WHERE t.chain_id = ${CHAIN_ID} AND t.address IN ${sql(addresses)}`;
  const known = new Map(rows.map((r) => [r.address, r]));
  const assets: Asset[] = addresses.map((address) => {
    const r = known.get(address), raw = got.raw.get(address)!;
    const decimals = r?.decimals ?? null;
    const balance = decimals === null ? null : Number(raw) / 10 ** decimals;
    const priceUsd = r?.price ?? null;
    return { address, symbol: r?.symbol ?? null, name: r?.name ?? null, decimals, balance, priceUsd, valueUsd: balance !== null && priceUsd !== null ? balance * priceUsd : null, hasPool: (r?.pools ?? 0) > 0 || address === NATIVE };
  });
  assets.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || Number(b.hasPool) - Number(a.hasPool));
  const priced = assets.filter((a) => a.valueUsd !== null);
  const totalUsd = priced.reduce((s, a) => s + (a.valueUsd ?? 0), 0);

  // History: hold today's balances fixed and re-price them hour by hour from each token's pricing pool.
  let history: Portfolio["history"] = [], change7d: number | null = null;
  try {
    const top = priced.filter((a) => (a.valueUsd ?? 0) > 0).slice(0, 12);
    const hypeRow = (await sql<{ source_pool: string | null; price: number | null }[]>`
      SELECT pr.source_pool, (pr.usd_x36_per_raw / 1e18)::float8 AS price FROM token_prices pr WHERE pr.chain_id = ${CHAIN_ID} AND pr.token = ${NATIVE}`)[0];
    const poolIds = [...new Set([...top.map((a) => known.get(a.address)?.source_pool), hypeRow?.source_pool].filter((p): p is string => !!p))];
    if (top.length && poolIds.length) {
      const [pools, hours] = await Promise.all([
        sql<{ pool_id: string; currency0: string; currency1: string; d0: number | null; d1: number | null }[]>`
          SELECT p.pool_id, p.currency0, p.currency1, t0.decimals AS d0, t1.decimals AS d1 FROM pools p
          LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
          LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
          WHERE p.chain_id = ${CHAIN_ID} AND p.pool_id IN ${sql(poolIds)}`,
        sql<{ pool_id: string; hour: Date; close_tick: number }[]>`
          SELECT pool_id, hour, close_tick FROM pool_hourly
          WHERE chain_id = ${CHAIN_ID} AND pool_id IN ${sql(poolIds)} AND hour > now() - interval '7 days' ORDER BY hour`,
      ]);
      const end = Math.floor(Date.now() / 3_600_000) * 3_600_000, grid = Array.from({ length: 168 }, (_, i) => end - (167 - i) * 3_600_000);
      // Per pool: the closing tick of each grid hour, carried forward (and the first known one carried back).
      const ticks = new Map<string, (number | null)[]>();
      for (const id of poolIds) {
        const own = hours.filter((h) => h.pool_id === id);
        let j = 0, last: number | null = own[0]?.close_tick ?? null;
        ticks.set(id, grid.map((g) => { while (j < own.length && own[j].hour.getTime() <= g) last = own[j++].close_tick; return last; }));
      }
      const meta = new Map(pools.map((p) => [p.pool_id, p]));
      /** Units of the pool's other token per one `token`, at grid hour i; and which token that other one is. */
      const ratio = (poolId: string, token: string, i: number): { other: string; v: number } | null => {
        const m = meta.get(poolId), tick = ticks.get(poolId)?.[i];
        if (!m || tick === null || tick === undefined || m.d0 === null || m.d1 === null) return null;
        const p01 = Math.exp(tick * LN_TICK) * 10 ** (m.d0 - m.d1);
        const wrapped = (a: string) => (a === "0xba876237b0f021a6c6d852d6c26e107997cc5e81" ? NATIVE : a);
        return wrapped(m.currency0) === wrapped(token) ? { other: wrapped(m.currency1), v: p01 } : { other: wrapped(m.currency0), v: 1 / p01 };
      };
      const usdc = "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65";
      const hypeAt = (i: number): number | null => {
        const r = hypeRow?.source_pool ? ratio(hypeRow.source_pool, NATIVE, i) : null;
        return r && r.other === usdc ? r.v : hypeRow?.price ?? null;
      };
      const priceAt = (a: Asset, i: number): number | null => {
        if (a.address === usdc) return 1;
        if (a.address === NATIVE || a.address === "0xba876237b0f021a6c6d852d6c26e107997cc5e81") return hypeAt(i);
        const src = known.get(a.address)?.source_pool;
        const r = src ? ratio(src, a.address, i) : null;
        if (!r) return a.priceUsd;
        const base = r.other === usdc ? 1 : r.other === NATIVE ? hypeAt(i) : null;
        return base === null ? a.priceUsd : r.v * base;
      };
      const rest = totalUsd - top.reduce((s, a) => s + (a.valueUsd ?? 0), 0);
      history = grid.map((g, i) => ({ t: new Date(g).toISOString(), v: rest + top.reduce((s, a) => s + (a.balance ?? 0) * (priceAt(a, i) ?? a.priceUsd ?? 0), 0) }));
      history[history.length - 1].v = totalUsd;
      if (history[0].v > 0) change7d = totalUsd / history[0].v - 1;
      if (history.every((h) => Math.abs(h.v - totalUsd) < 1e-9)) { history = []; change7d = null; }
    }
  } catch {
    history = []; change7d = null;
  }
  return { assets, totalUsd, unpriced: assets.length - priced.length, truncated: got.truncated, history, change7d };
}

/** LP fees of the last 24 hours, annualised against a pool's total liquidity. Null when either is missing or too small to mean anything. */
export async function poolFeeAprs(poolIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!poolIds.length) return out;
  const sql = await db();
  const rows = await sql<{ pool_id: string; fees: number | null; tvl: number | null }[]>`
    SELECT pool_id, fees_usd_24h::float8 AS fees, tvl_usd::float8 AS tvl FROM pool_stats WHERE chain_id = ${CHAIN_ID} AND pool_id IN ${sql(poolIds)}`;
  for (const r of rows) if (r.fees && r.fees > 0 && r.tvl && r.tvl >= 1000) out.set(r.pool_id, (r.fees * 365) / r.tvl);
  return out;
}
