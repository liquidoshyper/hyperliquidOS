import { type Decoded, decodeLog } from './decode.js';
import type { Batch, BlockRef, ChainReader, Checkpoint, PoolEventRow, PoolInit, PoolRow, RawLog, Store } from './types.js';

export interface SyncOptions {
  /** First block to index when there is no checkpoint yet. */
  startBlock: bigint;
  /** Blocks per eth_getLogs call. Alchemy's free tier allows 10. */
  logRange: bigint;
  /**
   * How many remembered block hashes to walk back through when looking for a reorg's common ancestor.
   * Also the distance from the head within which every log's block hash is checked against its header.
   */
  reorgDepth: number;
  /** Turns a log into a row. Defaults to the PoolManager decoder; main adds Uniswap v3 on top. */
  decode?: (log: RawLog, blockTime: bigint) => Decoded;
}

export interface SyncResult {
  /** 'synced' = caught up with the chain head; 'advanced' = wrote one batch; 'rolled_back' = undid a reorg. */
  status: 'synced' | 'advanced' | 'rolled_back';
  checkpoint: Checkpoint | null;
  pools: number;
  events: number;
  /** Earliest block time (unix seconds) among the swaps written, if any. Hourly aggregates from then on are stale. */
  firstSwapTime?: bigint;
}

/**
 * One step of the indexer: verify the checkpoint is still on the canonical chain,
 * then read one range of logs and store it together with the new checkpoint.
 * Calling it in a loop both backfills history and follows new blocks.
 */
export async function syncStep(chain: ChainReader, store: Store, opts: SyncOptions): Promise<SyncResult> {
  const checkpoint = await store.getCheckpoint();

  if (checkpoint) {
    // A failed read is not a reorg: it throws and the caller retries. Only a block the chain actually
    // returned, with a different hash, starts a rollback.
    const onChain = await chain.getBlock(checkpoint.blockNumber);
    if (onChain.hash.toLowerCase() !== checkpoint.blockHash.toLowerCase()) {
      const ancestor = await findCommonAncestor(chain, store, checkpoint.blockNumber, opts.reorgDepth);
      // Never undo the whole history on its own: with no remembered block left on the chain, stop and
      // let a person look. (On 28 Dec 2026 a failing RPC was read as a reorg and emptied the tables.)
      if (!ancestor) throw new Error(`reorg deeper than ${opts.reorgDepth} remembered blocks at ${checkpoint.blockNumber}; refusing to roll back to the start`);
      await store.rollbackTo(ancestor);
      return { status: 'rolled_back', checkpoint: ancestor, pools: 0, events: 0 };
    }
  }

  const head = await chain.getBlockNumber();
  const from = checkpoint ? checkpoint.blockNumber + 1n : opts.startBlock;
  if (from > head) return { status: 'synced', checkpoint, pools: 0, events: 0 };
  const to = from + opts.logRange - 1n > head ? head : from + opts.logRange - 1n;

  const logs = await chain.getLogs(from, to);
  const last = await chain.getBlock(to);

  // A log's own timestamp is trusted for blocks deeper than `reorgDepth`, which saves a header fetch per
  // block during backfill. Near the head, the header is fetched so each log can be confirmed on the chain.
  const headers = new Map<bigint, BlockRef>([[last.number, last]]);
  const times = new Map<bigint, bigint>();
  for (const log of logs) {
    if (headers.has(log.blockNumber) || times.has(log.blockNumber)) continue;
    const deep = head - log.blockNumber > BigInt(opts.reorgDepth);
    if (deep && log.blockTimestamp !== undefined) times.set(log.blockNumber, log.blockTimestamp);
    else headers.set(log.blockNumber, await chain.getBlock(log.blockNumber));
  }

  const pools: PoolRow[] = [];
  const events: PoolEventRow[] = [];
  const inits: PoolInit[] = [];
  const decode = opts.decode ?? decodeLog;
  for (const log of logs) {
    const header = headers.get(log.blockNumber);
    if (header && header.hash.toLowerCase() !== log.blockHash.toLowerCase()) {
      // The chain moved between the two calls. Write nothing; the next step re-reads this range.
      return { status: 'advanced', checkpoint, pools: 0, events: 0 };
    }
    const decoded = decode(log, header ? header.timestamp : times.get(log.blockNumber)!);
    if (decoded?.type === 'pool') pools.push(decoded.row);
    else if (decoded?.type === 'event') events.push(decoded.row);
    else if (decoded?.type === 'init') inits.push(decoded.row);
  }

  const batch: Batch = {
    pools,
    events,
    inits,
    blocks: [...headers.values()].sort((a, b) => (a.number < b.number ? -1 : 1)),
    checkpoint: { blockNumber: last.number, blockHash: last.hash },
  };
  await store.applyBatch(batch);
  const swapTimes = events.filter((e) => e.kind === 'swap').map((e) => e.blockTime);
  const firstSwapTime = swapTimes.length ? swapTimes.reduce((a, b) => (a < b ? a : b)) : undefined;
  return { status: 'advanced', checkpoint: batch.checkpoint, pools: pools.length, events: events.length, firstSwapTime };
}

/** Newest remembered block whose hash still matches the chain, or null if none within `depth`. */
async function findCommonAncestor(
  chain: ChainReader,
  store: Store,
  from: bigint,
  depth: number,
): Promise<Checkpoint | null> {
  const remembered = await store.getRecentBlocks(from, depth);
  for (const b of remembered) {
    const onChain = await chain.getBlock(b.number);
    if (onChain.hash.toLowerCase() === b.hash.toLowerCase()) {
      return { blockNumber: b.number, blockHash: b.hash };
    }
  }
  return null;
}
