import type { Sql } from 'postgres';
import type { PublicClient } from 'viem';
import { parseAbi } from 'viem';
import { ELYSIUM } from './chain.js';
import { computePrices, type PricedPool } from './pricing.js';
import type { Hex } from './types.js';

const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Recompute price, tick and in-range liquidity for pools with events after `sinceBlock`
 * (all pools when omitted). In-range liquidity follows the PoolManager's own rule: start from the
 * value reported by the last swap (or zero), then apply every later ModifyLiquidity whose range
 * contains the current tick.
 */
export async function refreshPoolState(sql: Sql, chainId: number, sinceBlock?: bigint): Promise<number> {
  const since = sinceBlock === undefined ? '-1' : sinceBlock.toString();
  const res = await sql`
    WITH touched AS (
      SELECT pool_id FROM pools WHERE chain_id = ${chainId} AND created_block > ${since}
      UNION
      SELECT DISTINCT pool_id FROM pool_events WHERE chain_id = ${chainId} AND block_number > ${since}
    ),
    base AS (
      SELECT p.pool_id,
        COALESCE(s.sqrt_price_x96, p.init_sqrt_price_x96) AS sqrt_price_x96,
        COALESCE(s.tick, p.init_tick) AS tick,
        COALESCE(s.liquidity, 0) AS liquidity,
        COALESCE(s.block_number, -1) AS s_block,
        COALESCE(s.log_index, -1) AS s_log,
        p.created_block
      FROM touched t
      JOIN pools p ON p.chain_id = ${chainId} AND p.pool_id = t.pool_id
      LEFT JOIN LATERAL (
        SELECT sqrt_price_x96, tick, liquidity, block_number, log_index FROM pool_events e
        WHERE e.chain_id = ${chainId} AND e.pool_id = p.pool_id AND e.kind = 'swap'
        ORDER BY block_number DESC, log_index DESC LIMIT 1
      ) s ON true
    )
    INSERT INTO pool_state (chain_id, pool_id, sqrt_price_x96, tick, liquidity, updated_block)
    SELECT ${chainId}, b.pool_id, b.sqrt_price_x96, b.tick,
      b.liquidity + COALESCE(m.delta, 0),
      GREATEST(b.s_block, COALESCE(m.last_block, -1), b.created_block)
    FROM base b
    LEFT JOIN LATERAL (
      SELECT sum(liquidity_delta) AS delta, max(block_number) AS last_block FROM pool_events e
      WHERE e.chain_id = ${chainId} AND e.pool_id = b.pool_id AND e.kind = 'modify_liquidity'
        AND (e.block_number, e.log_index) > (b.s_block, b.s_log)
        AND e.tick_lower <= b.tick AND b.tick < e.tick_upper
    ) m ON true
    ON CONFLICT (chain_id, pool_id) DO UPDATE SET sqrt_price_x96 = EXCLUDED.sqrt_price_x96,
      tick = EXCLUDED.tick, liquidity = EXCLUDED.liquidity, updated_block = EXCLUDED.updated_block`;
  return res.count;
}

const erc20 = parseAbi([
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function decimals() view returns (uint8)',
]);

// Symbols and names come from arbitrary contracts: keep printable characters only and cap the length.
const clean = (v: unknown) =>
  typeof v === 'string' ? v.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64) || null : null;

/** Fetch symbol, name and decimals for pool currencies not stored yet. Returns how many were added. */
export async function syncTokens(sql: Sql, client: PublicClient, chainId: number, batchSize = 100): Promise<number> {
  const missing = await sql`
    SELECT DISTINCT c AS address FROM (
      SELECT currency0 AS c FROM pools WHERE chain_id = ${chainId}
      UNION SELECT currency1 FROM pools WHERE chain_id = ${chainId}
    ) x WHERE NOT EXISTS (SELECT 1 FROM tokens t WHERE t.chain_id = ${chainId} AND t.address = x.c)`;
  let added = 0;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize).map((r) => r.address as Hex);
    const erc = batch.filter((a) => a !== ZERO);
    const results = erc.length
      ? await client.multicall({
          multicallAddress: ELYSIUM.multicall3,
          allowFailure: true,
          contracts: erc.flatMap((address) => [
            { address, abi: erc20, functionName: 'symbol' } as const,
            { address, abi: erc20, functionName: 'name' } as const,
            { address, abi: erc20, functionName: 'decimals' } as const,
          ]),
        })
      : [];
    for (const address of batch) {
      let symbol: string | null = 'HYPE';
      let name: string | null = 'HYPE';
      let decimals: number | null = 18;
      if (address !== ZERO) {
        const k = erc.indexOf(address) * 3;
        symbol = results[k].status === 'success' ? clean(results[k].result) : null;
        name = results[k + 1].status === 'success' ? clean(results[k + 1].result) : null;
        decimals = results[k + 2].status === 'success' ? Number(results[k + 2].result) : null;
      }
      await sql`
        INSERT INTO tokens (chain_id, address, symbol, name, decimals)
        VALUES (${chainId}, ${address}, ${symbol}, ${name}, ${decimals})
        ON CONFLICT (chain_id, address) DO NOTHING`;
      added++;
    }
  }
  return added;
}

const logoAbi = parseAbi(['function logo() view returns (string)']);

/**
 * Reduce what a token contract reports as its logo to an IPFS reference, "<cid>" or "<cid>/<path>".
 * Anything else (plain web links, data URIs, junk) is dropped: an IPFS id names its content, a web link does not.
 */
export function ipfsRef(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 400) return null;
  const m = /(?:^ipfs:\/\/(?:ipfs\/)?|\/ipfs\/)((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,80}))((?:\/(?!\.{1,2}(?:\/|$|[?#]))[A-Za-z0-9._~-]{1,80}){0,4})\/?(?:[?#].*)?$/.exec(v.trim());
  return m ? m[1] + m[2] : null;
}

/** Ask tokens not asked yet for their logo(). Returns how many were asked. */
export async function syncTokenLogos(sql: Sql, client: PublicClient, chainId: number, max = 6000, batchSize = 300): Promise<number> {
  const rows = await sql`
    SELECT address FROM tokens WHERE chain_id = ${chainId} AND logo_checked_at IS NULL AND address <> ${ZERO} LIMIT ${max}`;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize).map((r) => r.address as Hex);
    const results = await client.multicall({
      multicallAddress: ELYSIUM.multicall3,
      allowFailure: true,
      contracts: batch.map((address) => ({ address, abi: logoAbi, functionName: 'logo' } as const)),
    });
    const logos = results.map((r) => (r.status === 'success' ? ipfsRef(r.result) : null));
    await sql`
      UPDATE tokens t SET logo = x.logo, logo_checked_at = now()
      FROM unnest(${batch as string[]}::text[], ${logos}::text[]) AS x(address, logo)
      WHERE t.chain_id = ${chainId} AND t.address = x.address`;
  }
  return rows.length;
}

/** Recompute every token's USD price from pool_state and replace token_prices. */
export async function refreshPrices(sql: Sql, chainId: number, block: bigint, minDepthUsd = 1000n): Promise<number> {
  const rows = await sql`
    SELECT p.pool_id, p.currency0, p.currency1, p.hooks, s.sqrt_price_x96::text AS sp, s.liquidity::text AS l
    FROM pool_state s JOIN pools p ON p.chain_id = s.chain_id AND p.pool_id = s.pool_id
    WHERE s.chain_id = ${chainId} AND s.liquidity > 0`;
  const pools: PricedPool[] = rows.map((r) => ({
    poolId: r.pool_id, currency0: r.currency0, currency1: r.currency1, hooks: r.hooks,
    sqrtPriceX96: BigInt(r.sp), liquidity: BigInt(r.l),
  }));
  const prices = computePrices(pools, {
    usdc: ELYSIUM.usdc, usdcDecimals: 6, hype: [ZERO, ELYSIUM.whype], minDepthUsd,
  });
  await sql.begin(async (tx) => {
    await tx`DELETE FROM token_prices WHERE chain_id = ${chainId}`;
    const rows = [...prices].map(([token, p]) => ({
      chain_id: chainId, token, usd_x36_per_raw: p.usdX36PerRaw.toString(), source_pool: p.sourcePool, updated_block: block.toString(),
    }));
    for (let i = 0; i < rows.length; i += 2000) await tx`INSERT INTO token_prices ${tx(rows.slice(i, i + 2000))}`;
  });
  return prices.size;
}
