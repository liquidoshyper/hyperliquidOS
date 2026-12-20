import type { Sql } from 'postgres';
import { ELYSIUM } from './chain.js';
import { buildTickMap, poolAmounts, type LiquidityChange } from './liquidity.js';

const ZERO = '0x0000000000000000000000000000000000000000';
/** Tokens whose price does not depend on the pool being valued. */
export const REFERENCE_TOKENS = [ELYSIUM.usdc, ZERO, ELYSIUM.whype].map((a) => a.toLowerCase());

export async function getProgress(sql: Sql, chainId: number, name: string): Promise<bigint | undefined> {
  const r = await sql`SELECT block_number::text AS b FROM derived_progress WHERE chain_id = ${chainId} AND name = ${name}`;
  return r.length ? BigInt(r[0].b) : undefined;
}

export async function setProgress(sql: Sql, chainId: number, name: string, block: bigint): Promise<void> {
  await sql`
    INSERT INTO derived_progress (chain_id, name, block_number) VALUES (${chainId}, ${name}, ${block.toString()})
    ON CONFLICT (chain_id, name) DO UPDATE SET block_number = EXCLUDED.block_number`;
}

export async function clearProgress(sql: Sql, chainId: number, name: string): Promise<void> {
  await sql`DELETE FROM derived_progress WHERE chain_id = ${chainId} AND name = ${name}`;
}

/** Pools created or changed after `sinceBlock` (all pools when omitted). */
export async function touchedPools(sql: Sql, chainId: number, sinceBlock?: bigint): Promise<string[]> {
  const rows =
    sinceBlock === undefined
      ? await sql`SELECT pool_id FROM pools WHERE chain_id = ${chainId}`
      : await sql`
          SELECT pool_id FROM pools WHERE chain_id = ${chainId} AND created_block > ${sinceBlock.toString()}
          UNION
          SELECT DISTINCT pool_id FROM pool_events WHERE chain_id = ${chainId} AND block_number > ${sinceBlock.toString()}`;
  return rows.map((r) => r.pool_id as string);
}

/**
 * Recompute the token amounts backing all open liquidity for the given pools and store them,
 * then value them in USD. Returns how many pools could not be computed (incomplete history).
 */
export async function refreshPoolTvl(sql: Sql, chainId: number, poolIds: string[]): Promise<number> {
  if (!poolIds.length) return 0;
  const [state, ticks] = await Promise.all([
    sql`SELECT pool_id, sqrt_price_x96::text AS sp, updated_block::text AS b FROM pool_state
        WHERE chain_id = ${chainId} AND pool_id = ANY(${poolIds})`,
    sql`SELECT pool_id, tick_lower, tick_upper, sum(liquidity_delta)::text AS delta FROM pool_events
        WHERE chain_id = ${chainId} AND pool_id = ANY(${poolIds}) AND kind = 'modify_liquidity'
        GROUP BY pool_id, tick_lower, tick_upper`,
  ]);
  const changes = new Map<string, LiquidityChange[]>();
  for (const r of ticks) {
    const list = changes.get(r.pool_id) ?? [];
    list.push({ tickLower: r.tick_lower, tickUpper: r.tick_upper, liquidityDelta: BigInt(r.delta) });
    changes.set(r.pool_id, list);
  }
  const ids: string[] = [];
  const tvl0: string[] = [];
  const tvl1: string[] = [];
  const blocks: string[] = [];
  let failed = 0;
  for (const s of state) {
    try {
      const a = poolAmounts(buildTickMap(changes.get(s.pool_id) ?? []), BigInt(s.sp));
      ids.push(s.pool_id);
      tvl0.push(a.amount0.toString());
      tvl1.push(a.amount1.toString());
      blocks.push(s.b);
    } catch {
      failed++;
    }
  }
  if (ids.length) {
    await sql`
      INSERT INTO pool_stats (chain_id, pool_id, tvl0, tvl1, updated_block, updated_at)
      SELECT ${chainId}, x.pool_id, x.tvl0::numeric, x.tvl1::numeric, x.b::bigint, now()
      FROM unnest(${ids}::text[], ${tvl0}::text[], ${tvl1}::text[], ${blocks}::text[]) AS x(pool_id, tvl0, tvl1, b)
      ON CONFLICT (chain_id, pool_id) DO UPDATE SET tvl0 = EXCLUDED.tvl0, tvl1 = EXCLUDED.tvl1,
        updated_block = EXCLUDED.updated_block, updated_at = now()`;
    await revaluePools(sql, chainId, ids);
  }
  return failed;
}

/**
 * Value stored amounts at current prices. With `poolIds` only those pools; otherwise every pool
 * that already carries a meaningful value, so price moves show up without rewriting dust pools.
 */
export async function revaluePools(sql: Sql, chainId: number, poolIds?: string[]): Promise<number> {
  const res = await sql`
    UPDATE pool_stats s SET
      tvl_ref_usd = round(
        (CASE WHEN p.currency0 = ANY(${REFERENCE_TOKENS}) THEN COALESCE(s.tvl0 * p0.usd_x36_per_raw, 0) ELSE 0 END
       + CASE WHEN p.currency1 = ANY(${REFERENCE_TOKENS}) THEN COALESCE(s.tvl1 * p1.usd_x36_per_raw, 0) ELSE 0 END) / 1e36, 6),
      tvl_usd = round((s.tvl0 * p0.usd_x36_per_raw + s.tvl1 * p1.usd_x36_per_raw) / 1e36, 6)
    FROM pools p
    LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
    LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
    WHERE s.chain_id = ${chainId} AND p.chain_id = s.chain_id AND p.pool_id = s.pool_id
      AND ${poolIds ? sql`s.pool_id = ANY(${poolIds})` : sql`(s.tvl_ref_usd >= 100 OR s.swaps_24h > 0)`}`;
  return res.count;
}

/**
 * 24-hour volume, fees and swap count per pool, measured back from the newest indexed block and
 * valued at current prices. Volume is taken on the reference side when the pool has one.
 */
export async function refreshVolume24h(sql: Sql, chainId: number): Promise<number> {
  return sql.begin(async (tx) => {
    const [{ t }] = await tx`SELECT max(block_time) AS t FROM indexed_blocks WHERE chain_id = ${chainId}`;
    if (!t) return 0;
    await tx`
      CREATE TEMP TABLE recent ON COMMIT DROP AS
      SELECT h.pool_id, sum(h.swaps)::int AS swaps,
        round(COALESCE(
          CASE WHEN p.currency0 = ANY(${REFERENCE_TOKENS}) THEN sum(h.volume0) * p0.usd_x36_per_raw
               WHEN p.currency1 = ANY(${REFERENCE_TOKENS}) THEN sum(h.volume1) * p1.usd_x36_per_raw END,
          sum(h.volume0) * p0.usd_x36_per_raw, sum(h.volume1) * p1.usd_x36_per_raw, 0) / 1e36, 6) AS volume_usd,
        round((COALESCE(sum(h.fees0) * p0.usd_x36_per_raw, 0) + COALESCE(sum(h.fees1) * p1.usd_x36_per_raw, 0)) / 1e36, 6) AS fees_usd
      FROM pool_hourly h
      JOIN pools p ON p.chain_id = h.chain_id AND p.pool_id = h.pool_id
      LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
      LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
      WHERE h.chain_id = ${chainId} AND h.hour > ${t}::timestamptz - interval '24 hours'
      GROUP BY h.pool_id, p.currency0, p.currency1, p0.usd_x36_per_raw, p1.usd_x36_per_raw`;
    await tx`
      UPDATE pool_stats s SET volume_usd_24h = 0, fees_usd_24h = 0, swaps_24h = 0
      WHERE s.chain_id = ${chainId} AND s.swaps_24h > 0
        AND NOT EXISTS (SELECT 1 FROM recent r WHERE r.pool_id = s.pool_id)`;
    const res = await tx`
      UPDATE pool_stats s SET volume_usd_24h = r.volume_usd, fees_usd_24h = r.fees_usd, swaps_24h = r.swaps
      FROM recent r WHERE s.chain_id = ${chainId} AND s.pool_id = r.pool_id
        AND (s.volume_usd_24h, s.fees_usd_24h, s.swaps_24h) IS DISTINCT FROM (r.volume_usd, r.fees_usd, r.swaps)`;
    return res.count;
  });
}

/** Rebuild per-token totals from pool_stats. */
export async function refreshTokenStats(sql: Sql, chainId: number): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`DELETE FROM token_stats WHERE chain_id = ${chainId}`;
    const res = await tx`
      INSERT INTO token_stats (chain_id, token, pools, tvl_ref_usd, volume_usd_24h)
      SELECT ${chainId}, x.token, count(*)::int, sum(x.tvl), sum(x.vol) FROM (
        SELECT p.currency0 AS token, s.tvl_ref_usd AS tvl, s.volume_usd_24h AS vol
        FROM pools p JOIN pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id WHERE p.chain_id = ${chainId}
        UNION ALL
        SELECT p.currency1, s.tvl_ref_usd, s.volume_usd_24h
        FROM pools p JOIN pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id WHERE p.chain_id = ${chainId}
      ) x GROUP BY x.token`;
    return res.count;
  });
}
