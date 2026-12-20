import type { Sql } from 'postgres';
import type { PublicClient } from 'viem';
import { ELYSIUM } from './chain.js';
import { getProgress, setProgress } from './stats.js';
import type { Hex } from './types.js';

// keccak256("Transfer(address,address,uint256)")
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

interface RpcLog {
  topics: Hex[];
  blockNumber: Hex;
  logIndex: Hex;
}

/**
 * Advance position ownership by one block range. Only blocks at least `lag` behind the head are
 * read, so a reorg near the head never has to be undone here; ownership is that much behind.
 * Returns true when there is more to read right away.
 */
export async function syncPositionsStep(
  sql: Sql,
  client: PublicClient,
  chainId: number,
  opts: { startBlock: bigint; range: bigint; lag: bigint },
): Promise<boolean> {
  const head = await client.getBlockNumber();
  const safe = head - opts.lag;
  const done = await getProgress(sql, chainId, 'positions');
  const from = done === undefined ? opts.startBlock : done + 1n;
  if (from > safe) return false;
  const to = from + opts.range - 1n > safe ? safe : from + opts.range - 1n;
  const logs = (await client.request({
    method: 'eth_getLogs',
    params: [{ address: ELYSIUM.positionManager, topics: [TRANSFER], fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }],
  })) as unknown as RpcLog[];
  // Keep the last transfer of each token in the range; remember the first block it appeared in.
  const latest = new Map<string, { owner: string; first: bigint; last: bigint }>();
  const ordered = logs
    .filter((l) => l.topics.length === 4)
    .map((l) => ({ l, b: BigInt(l.blockNumber), i: Number(BigInt(l.logIndex)) }))
    .sort((a, b) => (a.b === b.b ? a.i - b.i : a.b < b.b ? -1 : 1));
  for (const { l, b } of ordered) {
    const tokenId = BigInt(l.topics[3]).toString();
    const owner = ('0x' + l.topics[2].slice(26)).toLowerCase();
    const seen = latest.get(tokenId);
    latest.set(tokenId, { owner, first: seen ? seen.first : b, last: b });
  }
  const rows = [...latest].map(([token_id, v]) => ({
    chain_id: chainId, token_id, owner: v.owner, minted_block: v.first.toString(), updated_block: v.last.toString(),
  }));
  await sql.begin(async (tx) => {
    for (let i = 0; i < rows.length; i += 1000) {
      await tx`
        INSERT INTO positions ${tx(rows.slice(i, i + 1000))}
        ON CONFLICT (chain_id, token_id) DO UPDATE SET owner = EXCLUDED.owner, updated_block = EXCLUDED.updated_block
        WHERE positions.updated_block <= EXCLUDED.updated_block`;
    }
    await setProgress(tx as unknown as Sql, chainId, 'positions', to);
  });
  return to < safe;
}
