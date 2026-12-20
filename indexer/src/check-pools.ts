// Compares what the indexer computed with the chain itself, at the checkpoint block.
// For every pool: price, tick and in-range liquidity in pool_state must equal StateView.
// For the DEEP busiest pools (default 25): the tick map rebuilt from ModifyLiquidity events must
// give the same in-range liquidity, which checks the data behind TVL and depth.
// Only meaningful for pools whose whole history is indexed.
// Usage: RPC_URL=... DATABASE_URL=... [RPC_AUTHORIZATION=...] [DEEP=25] npm run check-pools
import postgres from 'postgres';
import { stateViewAbi } from './abi.js';
import { ELYSIUM } from './chain.js';
import { activeLiquidity } from './liquidity.js';
import { loadTickMap } from './metrics.js';
import { PgStore } from './pg-store.js';
import { makeClient } from './rpc.js';
import { refreshPoolState } from './state.js';
import type { Hex } from './types.js';

const need = (n: string) => process.env[n] ?? (() => { throw new Error(`Missing environment variable ${n}`); })();
const sql = postgres(need('DATABASE_URL'), { onnotice: () => {} });
const client = makeClient({ url: need('RPC_URL'), authorization: process.env.RPC_AUTHORIZATION });
const chainId = ELYSIUM.chainId;
const deep = Number(process.env.DEEP ?? '25');

const checkpoint = await new PgStore(sql, chainId).getCheckpoint();
if (!checkpoint) throw new Error('Nothing indexed yet');
const block = checkpoint.blockNumber;
await refreshPoolState(sql, chainId);

const pools = await sql`
  SELECT p.pool_id, s.sqrt_price_x96::text AS sp, s.tick, s.liquidity::text AS l,
    (SELECT count(*) FROM pool_events e WHERE e.chain_id = p.chain_id AND e.pool_id = p.pool_id)::int AS events
  FROM pools p LEFT JOIN pool_state s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
  WHERE p.chain_id = ${chainId} ORDER BY events DESC`;

let bad = 0;
const fail = (id: string, why: string) => { bad++; if (bad <= 20) console.log(`FAIL  ${id}  ${why}`); };
const onChain = new Map<string, { sqrtPriceX96: bigint; tick: number; liquidity: bigint }>();
for (let i = 0; i < pools.length; i += 200) {
  const batch = pools.slice(i, i + 200);
  const res = await client.multicall({
    multicallAddress: ELYSIUM.multicall3, blockNumber: block, allowFailure: false,
    contracts: batch.flatMap((p) => [
      { address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [p.pool_id as Hex] } as const,
      { address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [p.pool_id as Hex] } as const,
    ]),
  });
  batch.forEach((p, k) => {
    const slot0 = res[2 * k] as readonly [bigint, number, number, number];
    const liquidity = res[2 * k + 1] as bigint;
    onChain.set(p.pool_id, { sqrtPriceX96: slot0[0], tick: slot0[1], liquidity });
    if (p.sp === null) return fail(p.pool_id, 'no pool_state row');
    if (BigInt(p.sp) !== slot0[0] || p.tick !== slot0[1]) fail(p.pool_id, `price ${p.sp} tick ${p.tick} vs chain ${slot0[0]} tick ${slot0[1]}`);
    else if (BigInt(p.l) !== liquidity) fail(p.pool_id, `liquidity ${p.l} vs chain ${liquidity}`);
  });
}
console.log(`pool_state: ${pools.length - bad} of ${pools.length} pools match the chain at block ${block}`);

let deepBad = 0;
const sample = pools.slice(0, deep);
for (const p of sample) {
  const chain = onChain.get(p.pool_id)!;
  const computed = activeLiquidity(await loadTickMap(sql, chainId, p.pool_id as Hex, block), chain.sqrtPriceX96);
  if (computed !== chain.liquidity) { deepBad++; console.log(`FAIL  ${p.pool_id}  tick map liquidity ${computed} vs chain ${chain.liquidity}`); }
}
console.log(`tick maps: ${sample.length - deepBad} of ${sample.length} busiest pools match`);
await sql.end();
process.exit(bad || deepBad ? 1 : 0);
