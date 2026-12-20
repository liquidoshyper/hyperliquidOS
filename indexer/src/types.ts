export type Hex = `0x${string}`;

export interface BlockRef {
  number: bigint;
  hash: Hex;
  parentHash: Hex;
  timestamp: bigint; // unix seconds
}

export interface RawLog {
  address: Hex;
  topics: [Hex, ...Hex[]] | [];
  data: Hex;
  blockNumber: bigint;
  blockHash: Hex;
  transactionHash: Hex;
  logIndex: number;
  /** Unix seconds, when the node includes it in the log (Alchemy does). Saves one header fetch per block. */
  blockTimestamp?: bigint;
}

/** What the indexer needs from a node. Kept small so tests can fake it. */
export interface ChainReader {
  getBlockNumber(): Promise<bigint>;
  getBlock(number: bigint): Promise<BlockRef>;
  getLogs(fromBlock: bigint, toBlock: bigint): Promise<RawLog[]>;
}

export interface PoolRow {
  poolId: Hex;
  currency0: Hex;
  currency1: Hex;
  fee: number;
  tickSpacing: number;
  hooks: Hex;
  initSqrtPriceX96: bigint;
  initTick: number;
  createdBlock: bigint;
  createdBlockHash: Hex;
  createdTx: Hex;
  createdAt: bigint; // unix seconds
  /** 'v4' when omitted. For 'v3' the pool id is the pool contract's address. */
  protocol?: 'v3' | 'v4';
}

/** A v3 pool's starting price, which arrives in its own event after the pool is created. */
export interface PoolInit {
  poolId: Hex;
  sqrtPriceX96: bigint;
  tick: number;
}

export type PoolEventKind = 'swap' | 'modify_liquidity' | 'donate';

export interface PoolEventRow {
  blockNumber: bigint;
  logIndex: number;
  blockHash: Hex;
  blockTime: bigint; // unix seconds
  txHash: Hex;
  poolId: Hex;
  kind: PoolEventKind;
  sender: Hex;
  amount0?: bigint;
  amount1?: bigint;
  sqrtPriceX96?: bigint;
  liquidity?: bigint;
  tick?: number;
  fee?: number;
  tickLower?: number;
  tickUpper?: number;
  liquidityDelta?: bigint;
  salt?: Hex;
}

export interface Checkpoint {
  blockNumber: bigint;
  blockHash: Hex;
}

export interface Batch {
  pools: PoolRow[];
  events: PoolEventRow[];
  inits?: PoolInit[];
  /** Blocks whose hashes are remembered for reorg detection (always includes the batch's last block). */
  blocks: BlockRef[];
  checkpoint: Checkpoint;
}

export interface Store {
  getCheckpoint(): Promise<Checkpoint | null>;
  /** Remembered block hashes at or below `from`, newest first. */
  getRecentBlocks(from: bigint, limit: number): Promise<{ number: bigint; hash: Hex }[]>;
  /** Write a batch and move the checkpoint, atomically. Must be safe to repeat. */
  applyBatch(batch: Batch): Promise<void>;
  /** Delete everything above `blockNumber` and set the checkpoint there (or clear it), atomically. */
  rollbackTo(checkpoint: Checkpoint | null): Promise<void>;
}
