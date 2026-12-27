// Hyperliquid TESTNET perp markets for the Perps preview. The market list, order book and candles come from
// Hyperliquid's public testnet info API; the per-market "read on Elysium" line comes from the EL1Read precompiles
// on Elysium testnet (hypercore.ts). Nothing here sends an order.
import "server-only";
import { perpQuote, type PerpQuote } from "./hypercore";

const INFO = (process.env.HYPERLIQUID_TESTNET_INFO_URL ?? "https://api.hyperliquid-testnet.xyz/info").trim();

async function info<T>(body: unknown): Promise<T | null> {
  try {
    const res = await fetch(INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000), cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch { return null; }
}

export interface PerpMarket {
  /** Index in Hyperliquid's universe: the number the precompiles take. */
  index: number; name: string; szDecimals: number; maxLeverage: number; isolatedOnly: boolean;
  mark: number | null; oracle: number | null; mid: number | null; prevDay: number | null;
  /** Hourly funding rate as a fraction. */
  funding: number | null; openInterestUsd: number | null; volumeUsd24h: number;
}

const num = (v: unknown) => { const n = Number(v); return v !== null && v !== undefined && v !== "" && Number.isFinite(n) ? n : null; };

export async function listPerpMarkets(): Promise<PerpMarket[] | null> {
  type Meta = { universe: { name: string; szDecimals: number; maxLeverage: number; onlyIsolated?: boolean; isDelisted?: boolean }[] };
  type Ctx = { funding?: string; openInterest?: string; prevDayPx?: string; dayNtlVlm?: string; oraclePx?: string; markPx?: string; midPx?: string | null };
  const d = await info<[Meta, Ctx[]]>({ type: "metaAndAssetCtxs" });
  if (!d || !Array.isArray(d) || !d[0]?.universe) return null;
  return d[0].universe.map((u, i) => {
    const c = d[1][i] ?? {};
    const mark = num(c.markPx), oi = num(c.openInterest);
    return {
      index: i, name: u.name, szDecimals: u.szDecimals, maxLeverage: u.maxLeverage, isolatedOnly: !!u.onlyIsolated,
      mark, oracle: num(c.oraclePx), mid: num(c.midPx), prevDay: num(c.prevDayPx), funding: num(c.funding),
      openInterestUsd: mark !== null && oi !== null ? mark * oi : null, volumeUsd24h: num(c.dayNtlVlm) ?? 0, delisted: !!u.isDelisted,
    };
  }).filter((m) => !(m as { delisted?: boolean }).delisted && m.mark !== null);
}

export interface BookLevel { px: number; sz: number }
export interface PerpDetail {
  market: PerpMarket; bids: BookLevel[]; asks: BookLevel[];
  /** The same market read through the precompiles on Elysium testnet; null when that read did not answer. */
  onChain: PerpQuote | null;
}

export async function getPerp(name: string): Promise<PerpDetail | null> {
  const all = await listPerpMarkets();
  const market = all?.find((m) => m.name.toLowerCase() === name.toLowerCase());
  if (!market) return null;
  const [book, onChain] = await Promise.all([
    info<{ levels: [{ px: string; sz: string }[], { px: string; sz: string }[]] }>({ type: "l2Book", coin: market.name, nSigFigs: 5 }),
    perpQuote(market.index).catch(() => null),
  ]);
  const side = (l?: { px: string; sz: string }[]) => (l ?? []).slice(0, 10).map((x) => ({ px: Number(x.px), sz: Number(x.sz) }));
  return {
    market, bids: side(book?.levels?.[0]), asks: side(book?.levels?.[1]),
    onChain,
  };
}

export const PERP_INTERVALS = { "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 } as const;
export type PerpInterval = keyof typeof PERP_INTERVALS;
export interface PerpCandle { time: number; open: number; high: number; low: number; close: number; volume: number }

/** Up to 300 candles of one market, oldest first. `time` is in seconds. */
export async function perpCandles(coin: string, interval: PerpInterval): Promise<PerpCandle[] | null> {
  const end = Date.now();
  const d = await info<{ t: number; o: string; h: string; l: string; c: string; v: string }[]>({ type: "candleSnapshot", req: { coin, interval, startTime: end - PERP_INTERVALS[interval] * 300_000, endTime: end } });
  if (!Array.isArray(d)) return null;
  return d.map((k) => ({ time: Math.floor(k.t / 1000), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c), volume: Number(k.v) })).filter((k) => k.close > 0);
}

/** Balance of an address on Hyperliquid testnet, in USDC. */
export async function perpAccount(address: string): Promise<{ accountValue: number; withdrawable: number } | null> {
  const d = await info<{ marginSummary?: { accountValue?: string }; withdrawable?: string }>({ type: "clearinghouseState", user: address });
  if (!d || !d.marginSummary) return null;
  return { accountValue: Number(d.marginSummary.accountValue ?? 0) || 0, withdrawable: Number(d.withdrawable ?? 0) || 0 };
}
