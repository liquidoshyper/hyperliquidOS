import type { Sql } from 'postgres';
import { buildTickMap, type TickNet } from './liquidity.js';
import type { Hex } from './types.js';

/**
 * Rebuild hourly aggregates for every hour at or after `since` (rounded down to the hour).
 * Deleting first keeps the table right after a reorg removed swaps.
 */
export async function rebuildHourly(sql: Sql, chainId: number, since: Date): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`DELETE FROM pool_hourly WHERE chain_id = ${chainId} AND hour >= date_trunc('hour', ${since}::timestamptz)`;
    const res = await tx`
      INSERT INTO pool_hourly (chain_id, pool_id, hour, swaps, volume0, volume1, fees0, fees1, close_sqrt_price_x96, close_tick)
      SELECT chain_id, pool_id, date_trunc('hour', block_time) AS hour,
        count(*),
        sum(abs(amount0)),
        sum(abs(amount1)),
        -- A negative amount is what the swapper paid in; the fee is charged on that side.
        sum(CASE WHEN amount0 < 0 THEN floor(-amount0 * fee / 1000000) ELSE 0 END),
        sum(CASE WHEN amount1 < 0 THEN floor(-amount1 * fee / 1000000) ELSE 0 END),
        (array_agg(sqrt_price_x96 ORDER BY block_number DESC, log_index DESC))[1],
        (array_agg(tick ORDER BY block_number DESC, log_index DESC))[1]
      FROM pool_events
      WHERE chain_id = ${chainId} AND kind = 'swap'
        AND block_time >= date_trunc('hour', ${since}::timestamptz)
      GROUP BY chain_id, pool_id, date_trunc('hour', block_time)`;
    return res.count;
  });
}

/** Net liquidity per tick for one pool, from all ModifyLiquidity events up to `uptoBlock` (inclusive). */
export async function loadTickMap(sql: Sql, chainId: number, poolId: Hex, uptoBlock?: bigint): Promise<TickNet[]> {
  const rows = await sql`
    SELECT tick_lower, tick_upper, sum(liquidity_delta)::text AS delta
    FROM pool_events
    WHERE chain_id = ${chainId} AND pool_id = ${poolId} AND kind = 'modify_liquidity'
      ${uptoBlock === undefined ? sql`` : sql`AND block_number <= ${uptoBlock.toString()}`}
    GROUP BY tick_lower, tick_upper`;
  return buildTickMap(rows.map((r) => ({ tickLower: r.tick_lower, tickUpper: r.tick_upper, liquidityDelta: BigInt(r.delta) })));
}

/** Latest known price of a pool: the last swap up to `uptoBlock`, or the initial price if it never traded. */
export async function loadPoolPrice(
  sql: Sql,
  chainId: number,
  poolId: Hex,
  uptoBlock?: bigint,
): Promise<{ sqrtPriceX96: bigint; tick: number } | null> {
  const swaps = await sql`
    SELECT sqrt_price_x96::text AS p, tick FROM pool_events
    WHERE chain_id = ${chainId} AND pool_id = ${poolId} AND kind = 'swap'
      ${uptoBlock === undefined ? sql`` : sql`AND block_number <= ${uptoBlock.toString()}`}
    ORDER BY block_number DESC, log_index DESC LIMIT 1`;
  if (swaps.length) return { sqrtPriceX96: BigInt(swaps[0].p), tick: swaps[0].tick };
  const init = await sql`
    SELECT init_sqrt_price_x96::text AS p, init_tick AS tick FROM pools
    WHERE chain_id = ${chainId} AND pool_id = ${poolId}
      ${uptoBlock === undefined ? sql`` : sql`AND created_block <= ${uptoBlock.toString()}`}`;
  return init.length ? { sqrtPriceX96: BigInt(init[0].p), tick: init[0].tick } : null;
}
