// Compares what the indexer computed with the chain itself, at the checkpoint block:
// for every pool created since START_BLOCK, the price and in-range liquidity derived from
// stored events must equal StateView.getSlot0 / getLiquidity.
// Only meaningful for pools whose whole history is indexed.
// Usage: RPC_URL=... DATABASE_URL=... [RPC_AUTHORIZATION=...] npm run check-pools
import postgres from 'postgres';
import { stateViewAbi } from './abi.js';
import { ELYSIUM } from './chain.js';
import { activeLiquidity, poolAmounts } from './liquidity.js';
import { loadPoolPrice, loadTickMap } from './metrics.js';
import { PgStore } from './pg-store.js';
import { makeClient } from './rpc.js';
import type { Hex } from './types.js';

const need = (n: string) => process.env[n] ?? (() => { throw new Error(`Missing environment variable ${n}`); })();
const sql = postgres(need('DATABASE_URL'), { onnotice: () => {} });
const client = makeClient({ url: need('RPC_URL'), authorization: process.env.RPC_AUTHORIZATION });
const chainId = ELYSIUM.chainId;

const checkpoint = await new PgStore(sql, chainId).getCheckpoint();
if (!checkpoint) throw new Error('Nothing indexed yet');
const block = checkpoint.blockNumber;
const pools = await sql`SELECT pool_id FROM pools WHERE chain_id = ${chainId} ORDER BY created_block`;

let bad = 0;
for (const { pool_id } of pools) {
  const id = pool_id as Hex;
  const [price, ticks] = await Promise.all([loadPoolPrice(sql, chainId, id, block), loadTickMap(sql, chainId, id, block)]);
  const [slot0, liquidity] = await Promise.all([
    client.readContract({ address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [id], blockNumber: block }),
    client.readContract({ address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [id], blockNumber: block }),
  ]);
  const computed = price ? activeLiquidity(ticks, price.sqrtPriceX96) : 0n;
  const ok = !!price && price.sqrtPriceX96 === slot0[0] && price.tick === slot0[1] && computed === liquidity;
  if (!ok) bad++;
  const amounts = price ? poolAmounts(ticks, price.sqrtPriceX96) : { amount0: 0n, amount1: 0n };
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  liquidity ${computed} vs chain ${liquidity}, tick ${price?.tick} vs ${slot0[1]}, amounts ${amounts.amount0} / ${amounts.amount1}`);
}
console.log(`${pools.length - bad} of ${pools.length} pools match the chain at block ${block}`);
await sql.end();
process.exit(bad ? 1 : 0);
