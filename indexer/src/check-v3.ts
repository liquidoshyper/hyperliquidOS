// Compare every indexed Uniswap v3 pool's price, tick and in-range liquidity with the pool contract itself,
// read at the indexer's checkpoint block. Exits 1 on any mismatch.
import postgres from 'postgres';
import { parseAbi } from 'viem';
import { ELYSIUM } from './chain.js';
import { loadConfig } from './config.js';
import { makeClient } from './rpc.js';
import { refreshPoolState } from './state.js';
import type { Hex } from './types.js';

const cfg = loadConfig();
const sql = postgres(cfg.databaseUrl, { onnotice: () => {} });
const client = makeClient({ url: cfg.rpcUrl, authorization: cfg.rpcAuthorization });
const abi = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 a, uint16 b, uint16 c, uint8 d, bool e)',
  'function liquidity() view returns (uint128)',
]);
const [cp] = await sql`SELECT block_number::text AS b FROM indexer_checkpoints WHERE chain_id = ${cfg.chainId}`;
const block = BigInt(cp.b);
await refreshPoolState(sql, cfg.chainId);
const rows = await sql`
  SELECT p.pool_id, s.sqrt_price_x96::text AS sp, s.tick, s.liquidity::text AS l
  FROM pools p JOIN pool_state s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
  WHERE p.chain_id = ${cfg.chainId} AND p.protocol = 'v3' ORDER BY p.pool_id`;
let bad = 0;
for (let i = 0; i < rows.length; i += 100) {
  const part = rows.slice(i, i + 100);
  const res = await client.multicall({
    multicallAddress: ELYSIUM.multicall3, allowFailure: true, blockNumber: block,
    contracts: part.flatMap((r) => [
      { address: r.pool_id as Hex, abi, functionName: 'slot0' } as const,
      { address: r.pool_id as Hex, abi, functionName: 'liquidity' } as const,
    ]),
  });
  part.forEach((r, k) => {
    const a = res[k * 2], b = res[k * 2 + 1];
    if (a.status !== 'success' || b.status !== 'success') { bad++; console.log('call failed', r.pool_id); return; }
    const [sp, tick] = a.result as unknown as readonly [bigint, number];
    if (sp.toString() !== r.sp || tick !== r.tick || (b.result as bigint).toString() !== r.l) {
      bad++;
      console.log('MISMATCH', r.pool_id, 'price', r.sp, sp.toString(), 'tick', r.tick, tick, 'liquidity', r.l, (b.result as bigint).toString());
    }
  });
}
console.log(`${rows.length - bad}/${rows.length} v3 pools match the chain at block ${block}`);
await sql.end();
process.exit(bad ? 1 : 0);
