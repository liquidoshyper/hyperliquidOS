import { RETIRED_HYLQ, holdsRetired } from "./tokenomics";
import "server-only";
import { db } from "@/lib/db";
import { REFERENCE_TOKENS } from "./format";

export const CHAIN_ID = 99901;

/** Small in-process cache so a burst of visitors shares one query. */
const memo = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load().catch((e) => {
    memo.delete(key);
    throw e;
  });
  memo.set(key, { at: Date.now(), value });
  if (memo.size > 500) for (const [k, v] of memo) if (Date.now() - v.at > 300_000) memo.delete(k);
  return value;
}

export interface Status {
  ready: boolean;
  block: number | null;
  blockTime: string | null;
  lagSeconds: number | null;
  statsReady: boolean;
}

/** How fresh the indexed data is. `ready` is false while the tables do not exist yet. */
export function getStatus(): Promise<Status> {
  return cached("status", 5_000, async () => {
    const sql = await db();
    try {
      const rows = await sql`
        SELECT c.block_number::text AS block, b.block_time, c.updated_at,
          EXISTS (SELECT 1 FROM derived_progress d WHERE d.chain_id = c.chain_id AND d.name = 'pool_stats') AS stats
        FROM indexer_checkpoints c
        LEFT JOIN indexed_blocks b ON b.chain_id = c.chain_id AND b.block_number = c.block_number
        WHERE c.chain_id = ${CHAIN_ID}`;
      if (!rows.length) return { ready: false, block: null, blockTime: null, lagSeconds: null, statsReady: false };
      const t: Date | null = rows[0].block_time;
      return {
        ready: true,
        block: Number(rows[0].block),
        blockTime: t ? t.toISOString() : null,
        lagSeconds: t ? Math.max(0, Math.round((Date.now() - t.getTime()) / 1000)) : null,
        statsReady: rows[0].stats,
      };
    } catch (e) {
      if ((e as { code?: string }).code === "42P01") return { ready: false, block: null, blockTime: null, lagSeconds: null, statsReady: false };
      throw e;
    }
  });
}

export interface Overview {
  pools: number;
  tokens: number;
  tvlRefUsd: number;
  volumeUsd24h: number;
  feesUsd24h: number;
  swaps24h: number;
  hypeUsd: number | null;
}

export function getOverview(): Promise<Overview> {
  return cached("overview", 60_000, async () => {
    const sql = await db();
    const [a] = await sql`
      SELECT count(*)::int AS pools, COALESCE(sum(tvl_ref_usd), 0)::float8 AS tvl, COALESCE(sum(volume_usd_24h), 0)::float8 AS vol,
        COALESCE(sum(fees_usd_24h), 0)::float8 AS fees, COALESCE(sum(swaps_24h), 0)::int AS swaps
      FROM pool_stats WHERE chain_id = ${CHAIN_ID}`;
    const [b] = await sql`SELECT count(*)::int AS tokens FROM tokens WHERE chain_id = ${CHAIN_ID}`;
    const hype = await sql`
      SELECT (usd_x36_per_raw / 1e18)::float8 AS p FROM token_prices
      WHERE chain_id = ${CHAIN_ID} AND token = '0x0000000000000000000000000000000000000000'`;
    return {
      pools: a.pools, tokens: b.tokens, tvlRefUsd: a.tvl, volumeUsd24h: a.vol, feesUsd24h: a.fees, swaps24h: a.swaps,
      hypeUsd: hype.length ? hype[0].p : null,
    };
  });
}

export interface TokenRef {
  address: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
}

export interface PoolRow {
  poolId: string;
  token0: TokenRef;
  token1: TokenRef;
  fee: number;
  tickSpacing: number;
  hooks: string;
  /** "v4" pools live inside the PoolManager; a "v3" pool is its own contract and its id is that address. */
  protocol: "v3" | "v4";
  createdAt: string;
  tick: number | null;
  tvlRefUsd: number;
  tvlUsd: number | null;
  volumeUsd24h: number;
  feesUsd24h: number;
  swaps24h: number;
}

export type PoolSort = "tvl" | "volume" | "new" | "trending";
export type Protocol = "v3" | "v4";

// Shared SELECT list. Postgres returns the token columns flat; `toPool` folds them.
function toPool(r: Record<string, unknown>): PoolRow {
  return {
    poolId: r.pool_id as string,
    token0: { address: r.currency0 as string, symbol: r.s0 as string | null, name: r.n0 as string | null, decimals: r.d0 as number | null },
    token1: { address: r.currency1 as string, symbol: r.s1 as string | null, name: r.n1 as string | null, decimals: r.d1 as number | null },
    fee: r.fee as number,
    tickSpacing: r.tick_spacing as number,
    hooks: r.hooks as string,
    protocol: r.protocol === "v3" ? "v3" : "v4",
    createdAt: (r.created_at as Date).toISOString(),
    tick: (r.tick as number | null) ?? null,
    tvlRefUsd: (r.tvl_ref as number | null) ?? 0,
    tvlUsd: (r.tvl as number | null) ?? null,
    volumeUsd24h: (r.vol as number | null) ?? 0,
    feesUsd24h: (r.fees as number | null) ?? 0,
    swaps24h: (r.swaps as number | null) ?? 0,
  };
}

const TICK_CAP = 4000;
const HEX40 = /^0x[0-9a-f]{40}$/;
const HEX64 = /^0x[0-9a-f]{64}$/;

export interface PoolQuery {
  sort?: PoolSort;
  q?: string;
  token?: string;
  protocol?: Protocol;
  page?: number;
  pageSize?: number;
}

/** Pools, ranked. `q` accepts a pool id, a token address, or the start of a token symbol. */
export function listPools(query: PoolQuery = {}): Promise<{ rows: PoolRow[]; hasMore: boolean }> {
  const sort: PoolSort = query.sort === "volume" || query.sort === "new" || query.sort === "trending" ? query.sort : "tvl";
  const protocol = query.protocol === "v3" || query.protocol === "v4" ? query.protocol : "";
  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const page = Math.min(Math.max(query.page ?? 1, 1), 400);
  const q = (query.q ?? "").trim().toLowerCase().slice(0, 80);
  const token = (query.token ?? "").trim().toLowerCase();
  return cached(`pools:${sort}:${protocol}:${q}:${token}:${page}:${pageSize}`, 10_000, async () => {
    const sql = await db();
    let filter = sql``;
    if (HEX40.test(token)) filter = sql`AND (p.currency0 = ${token} OR p.currency1 = ${token})`;
    else if (HEX64.test(q)) filter = sql`AND p.pool_id = ${q}`;
    else if (HEX40.test(q)) filter = sql`AND (p.currency0 = ${q} OR p.currency1 = ${q} OR p.pool_id = ${q})`;
    else if (q) {
      // Symbols are free text chosen by token deployers; match the start only, and escape LIKE wildcards.
      const like = q.replace(/[\\%_]/g, "\\$&") + "%";
      const found = await sql`
        SELECT t.address FROM tokens t
        LEFT JOIN token_stats ts ON ts.chain_id = t.chain_id AND ts.token = t.address
        WHERE t.chain_id = ${CHAIN_ID} AND lower(t.symbol) LIKE ${like}
        ORDER BY ts.tvl_ref_usd DESC NULLS LAST LIMIT 40`;
      const addresses = found.map((r) => r.address as string);
      if (!addresses.length) return { rows: [], hasMore: false };
      filter = sql`AND (p.currency0 = ANY(${addresses}) OR p.currency1 = ANY(${addresses}))`;
    }
    const order =
      sort === "volume" ? sql`s.volume_usd_24h DESC NULLS LAST, s.tvl_ref_usd DESC NULLS LAST`
      : sort === "new" ? sql`p.created_block DESC`
      // Trending = the most swaps in the last 24 hours, whatever their size.
      : sort === "trending" ? sql`s.swaps_24h DESC NULLS LAST, s.volume_usd_24h DESC NULLS LAST`
      : sql`s.tvl_ref_usd DESC NULLS LAST, s.volume_usd_24h DESC NULLS LAST`;
    const rows = await sql`
      SELECT p.pool_id, p.currency0, p.currency1, p.fee, p.tick_spacing, p.hooks, p.protocol, p.created_at,
        t0.symbol AS s0, t0.name AS n0, t0.decimals AS d0, t1.symbol AS s1, t1.name AS n1, t1.decimals AS d1,
        st.tick, s.tvl_ref_usd::float8 AS tvl_ref, s.tvl_usd::float8 AS tvl,
        s.volume_usd_24h::float8 AS vol, s.fees_usd_24h::float8 AS fees, s.swaps_24h AS swaps
      FROM pools p
      ${sort === "new" || q || HEX40.test(token) ? sql`LEFT JOIN` : sql`JOIN`} pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
      LEFT JOIN pool_state st ON st.chain_id = p.chain_id AND st.pool_id = p.pool_id
      LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
      LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
      WHERE p.chain_id = ${CHAIN_ID} ${filter} ${protocol ? sql`AND p.protocol = ${protocol}` : sql``}
        ${sort === "trending" ? sql`AND s.swaps_24h > 0` : sql``}
      ORDER BY ${order}
      LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
    // The retired HYLQ token is left out of lists. A search for its address or its pool id still finds it, so holders can exit.
    const asked = HEX40.test(token) || HEX64.test(q) || HEX40.test(q);
    return { rows: rows.slice(0, pageSize).filter((r) => asked || !holdsRetired(String(r.currency0), String(r.currency1))).map(toPool), hasMore: rows.length > pageSize };
  });
}

export interface HourPoint {
  hour: string;
  swaps: number;
  volume0: string;
  volume1: string;
  closeTick: number;
}

export interface PoolEvent {
  kind: "swap" | "modify_liquidity" | "donate";
  blockNumber: number;
  time: string;
  txHash: string;
  sender: string;
  amount0: string | null;
  amount1: string | null;
  tickLower: number | null;
  tickUpper: number | null;
  liquidityDelta: string | null;
}

export interface PoolDetail extends PoolRow {
  createdBlock: number;
  createdTx: string;
  sqrtPriceX96: string | null;
  liquidity: string | null;
  tvl0: string | null;
  tvl1: string | null;
  price0Usd: number | null;
  price1Usd: number | null;
  hours: HourPoint[];
  events: PoolEvent[];
  /** Net liquidity change at each initialised tick, ascending. Capped; `ticksTruncated` says when. */
  ticks: { tick: number; net: string }[];
  ticksTruncated: boolean;
}

export function getPool(poolId: string): Promise<PoolDetail | null> {
  const id = poolId.toLowerCase();
  if (!HEX64.test(id) && !HEX40.test(id)) return Promise.resolve(null);
  return cached(`pool:${id}`, 15_000, async () => {
    const sql = await db();
    const rows = await sql`
      SELECT p.pool_id, p.currency0, p.currency1, p.fee, p.tick_spacing, p.hooks, p.protocol, p.created_at,
        p.created_block::text AS created_block, p.created_tx,
        t0.symbol AS s0, t0.name AS n0, t0.decimals AS d0, t1.symbol AS s1, t1.name AS n1, t1.decimals AS d1,
        st.tick, st.sqrt_price_x96::text AS sp, st.liquidity::text AS liq,
        s.tvl0::text AS tvl0, s.tvl1::text AS tvl1, s.tvl_ref_usd::float8 AS tvl_ref, s.tvl_usd::float8 AS tvl,
        s.volume_usd_24h::float8 AS vol, s.fees_usd_24h::float8 AS fees, s.swaps_24h AS swaps,
        (p0.usd_x36_per_raw * power(10::numeric, COALESCE(t0.decimals, 0)) / 1e36)::float8 AS price0,
        (p1.usd_x36_per_raw * power(10::numeric, COALESCE(t1.decimals, 0)) / 1e36)::float8 AS price1
      FROM pools p
      LEFT JOIN pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
      LEFT JOIN pool_state st ON st.chain_id = p.chain_id AND st.pool_id = p.pool_id
      LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
      LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
      LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
      LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
      WHERE p.chain_id = ${CHAIN_ID} AND p.pool_id = ${id}`;
    if (!rows.length) return null;
    const r = rows[0];
    const [hours, events, ticks] = await Promise.all([
      sql`SELECT hour, swaps, volume0::text AS v0, volume1::text AS v1, close_tick FROM pool_hourly
          WHERE chain_id = ${CHAIN_ID} AND pool_id = ${id} ORDER BY hour DESC LIMIT 168`,
      sql`SELECT kind, block_number::text AS b, block_time, tx_hash, sender, amount0::text AS a0, amount1::text AS a1,
            tick_lower, tick_upper, liquidity_delta::text AS ld
          FROM pool_events WHERE chain_id = ${CHAIN_ID} AND pool_id = ${id}
          ORDER BY block_number DESC, log_index DESC LIMIT 30`,
      sql`SELECT tick, sum(net)::text AS net FROM (
            SELECT tick_lower AS tick, liquidity_delta AS net FROM pool_events
            WHERE chain_id = ${CHAIN_ID} AND pool_id = ${id} AND kind = 'modify_liquidity'
            UNION ALL
            SELECT tick_upper, -liquidity_delta FROM pool_events
            WHERE chain_id = ${CHAIN_ID} AND pool_id = ${id} AND kind = 'modify_liquidity'
          ) x GROUP BY tick HAVING sum(net) <> 0 ORDER BY tick LIMIT ${TICK_CAP + 1}`,
    ]);
    return {
      ...toPool(r),
      createdBlock: Number(r.created_block),
      createdTx: r.created_tx,
      sqrtPriceX96: r.sp ?? null,
      liquidity: r.liq ?? null,
      tvl0: r.tvl0 ?? null,
      tvl1: r.tvl1 ?? null,
      price0Usd: t(r.d0, r.price0),
      price1Usd: t(r.d1, r.price1),
      hours: hours.map((h) => ({ hour: (h.hour as Date).toISOString(), swaps: h.swaps, volume0: h.v0, volume1: h.v1, closeTick: h.close_tick })).reverse(),
      events: events.map((e) => ({
        kind: e.kind, blockNumber: Number(e.b), time: (e.block_time as Date).toISOString(), txHash: e.tx_hash, sender: e.sender,
        amount0: e.a0, amount1: e.a1, tickLower: e.tick_lower, tickUpper: e.tick_upper, liquidityDelta: e.ld,
      })),
      ticks: ticks.slice(0, TICK_CAP).map((x) => ({ tick: x.tick, net: x.net })),
      ticksTruncated: ticks.length > TICK_CAP,
    };
  });
}
// A USD price per whole token needs the token's decimals; without them there is no honest number.
const t = (decimals: number | null, price: number | null) => (decimals === null || price === null ? null : price);

export interface TokenRow extends TokenRef {
  priceUsd: number | null;
  pools: number;
  tvlRefUsd: number;
  volumeUsd24h: number;
  /** Swaps in the last 24 hours across the token's pools; only filled by the trending ranking. */
  swaps24h?: number;
}

export type TokenSort = "tvl" | "volume" | "new" | "trending";

export function listTokens(query: { sort?: TokenSort; page?: number; pageSize?: number } = {}): Promise<{ rows: TokenRow[]; hasMore: boolean }> {
  const sort: TokenSort = query.sort === "volume" || query.sort === "new" || query.sort === "trending" ? query.sort : "tvl";
  const pageSize = Math.min(Math.max(query.pageSize ?? 25, 1), 100);
  const page = Math.min(Math.max(query.page ?? 1, 1), 400);
  return cached(`tokens:${sort}:${page}:${pageSize}`, 15_000, async () => {
    const sql = await db();
    const cols = sql`t.symbol, t.name, t.decimals, COALESCE(s.pools, 0) AS pools, COALESCE(s.tvl_ref_usd, 0)::float8 AS tvl, COALESCE(s.volume_usd_24h, 0)::float8 AS vol,
        (pr.usd_x36_per_raw * power(10::numeric, t.decimals) / 1e36)::float8 AS price`;
    const joins = (key: ReturnType<typeof sql>) => sql`
      LEFT JOIN tokens t ON t.chain_id = ${CHAIN_ID} AND t.address = ${key}
      LEFT JOIN token_prices pr ON pr.chain_id = ${CHAIN_ID} AND pr.token = ${key}`;
    const page_ = sql`LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
    let rows;
    if (sort === "new") {
      // Newest = the tokens of the most recently created pools, reference tokens left out. Works while history is still syncing.
      rows = await sql`
        SELECT n.token, ${cols}, n.swaps
        FROM (
          SELECT token, max(created_block) AS b, 0 AS swaps FROM (
            SELECT currency0 AS token, created_block FROM (SELECT currency0, currency1, created_block FROM pools WHERE chain_id = ${CHAIN_ID} ORDER BY created_block DESC LIMIT 2000) a
            UNION ALL
            SELECT currency1, created_block FROM (SELECT currency0, currency1, created_block FROM pools WHERE chain_id = ${CHAIN_ID} ORDER BY created_block DESC LIMIT 2000) b
          ) x WHERE token <> ALL(${[...REFERENCE_TOKENS]}) GROUP BY token
        ) n
        LEFT JOIN token_stats s ON s.chain_id = ${CHAIN_ID} AND s.token = n.token ${joins(sql`n.token`)}
        ORDER BY n.b DESC, n.token ${page_}`;
    } else if (sort === "trending") {
      // Trending = the most swaps in the last 24 hours across a token's pools, reference tokens left out.
      rows = await sql`
        SELECT n.token, ${cols}, n.swaps
        FROM (
          SELECT token, sum(swaps)::int AS swaps FROM (
            SELECT p.currency0 AS token, ps.swaps_24h AS swaps FROM pool_stats ps JOIN pools p ON p.chain_id = ps.chain_id AND p.pool_id = ps.pool_id WHERE ps.chain_id = ${CHAIN_ID} AND ps.swaps_24h > 0
            UNION ALL
            SELECT p.currency1, ps.swaps_24h FROM pool_stats ps JOIN pools p ON p.chain_id = ps.chain_id AND p.pool_id = ps.pool_id WHERE ps.chain_id = ${CHAIN_ID} AND ps.swaps_24h > 0
          ) x WHERE token <> ALL(${[...REFERENCE_TOKENS]}) GROUP BY token
        ) n
        LEFT JOIN token_stats s ON s.chain_id = ${CHAIN_ID} AND s.token = n.token ${joins(sql`n.token`)}
        ORDER BY n.swaps DESC, n.token ${page_}`;
    } else {
      rows = await sql`
        SELECT s.token, ${cols}, 0 AS swaps
        FROM token_stats s ${joins(sql`s.token`)}
        WHERE s.chain_id = ${CHAIN_ID}
        ORDER BY ${sort === "volume" ? sql`s.volume_usd_24h DESC, s.tvl_ref_usd DESC` : sql`s.tvl_ref_usd DESC, s.volume_usd_24h DESC`} ${page_}`;
    }
    return {
      rows: rows.slice(0, pageSize).filter((r) => String(r.token).toLowerCase() !== RETIRED_HYLQ).map((r) => ({
        address: r.token, symbol: r.symbol, name: r.name, decimals: r.decimals,
        priceUsd: r.price ?? null, pools: r.pools, tvlRefUsd: r.tvl, volumeUsd24h: r.vol, swaps24h: r.swaps ?? 0,
      })),
      hasMore: rows.length > pageSize,
    };
  });
}

export function getToken(address: string): Promise<TokenRow | null> {
  const a = address.toLowerCase();
  if (!HEX40.test(a)) return Promise.resolve(null);
  return cached(`token:${a}`, 30_000, async () => {
    const sql = await db();
    const rows = await sql`
      SELECT t.address, t.symbol, t.name, t.decimals, COALESCE(s.pools, 0) AS pools,
        COALESCE(s.tvl_ref_usd, 0)::float8 AS tvl, COALESCE(s.volume_usd_24h, 0)::float8 AS vol,
        (pr.usd_x36_per_raw * power(10::numeric, t.decimals) / 1e36)::float8 AS price
      FROM tokens t
      LEFT JOIN token_stats s ON s.chain_id = t.chain_id AND s.token = t.address
      LEFT JOIN token_prices pr ON pr.chain_id = t.chain_id AND pr.token = t.address
      WHERE t.chain_id = ${CHAIN_ID} AND t.address = ${a}`;
    if (!rows.length) return null;
    const r = rows[0];
    return { address: r.address, symbol: r.symbol, name: r.name, decimals: r.decimals, priceUsd: r.price ?? null, pools: r.pools, tvlRefUsd: r.tvl, volumeUsd24h: r.vol };
  });
}

/** Swaps per hour across all pools for the 72 hours before the newest hour with data. */
export function getActivity(): Promise<{ hour: string; swaps: number }[]> {
  return cached("activity", 60_000, async () => {
    const sql = await db();
    const rows = await sql`
      SELECT hour, sum(swaps)::int AS swaps FROM pool_hourly
      WHERE chain_id = ${CHAIN_ID}
        AND hour > (SELECT max(hour) FROM pool_hourly WHERE chain_id = ${CHAIN_ID}) - interval '72 hours'
      GROUP BY hour ORDER BY hour`;
    return rows.map((r) => ({ hour: (r.hour as Date).toISOString(), swaps: r.swaps }));
  });
}
