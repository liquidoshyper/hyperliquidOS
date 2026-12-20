import type { Batch, Checkpoint, Hex, PoolEventRow, PoolRow, Store } from './types.js';

/** In-memory Store for tests and dry runs. Mirrors the Postgres store's semantics. */
export class MemoryStore implements Store {
  checkpoint: Checkpoint | null = null;
  blocks = new Map<bigint, Hex>();
  pools = new Map<string, PoolRow>();
  events = new Map<string, PoolEventRow>();

  async getCheckpoint() {
    return this.checkpoint;
  }

  async getRecentBlocks(from: bigint, limit: number) {
    return [...this.blocks.entries()]
      .filter(([n]) => n <= from)
      .sort((a, b) => (a[0] > b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([number, hash]) => ({ number, hash }));
  }

  async applyBatch(batch: Batch) {
    for (const p of batch.pools) this.pools.set(p.poolId, p);
    for (const n of batch.inits ?? []) {
      const p = this.pools.get(n.poolId);
      if (p && p.initSqrtPriceX96 === 0n) this.pools.set(n.poolId, { ...p, initSqrtPriceX96: n.sqrtPriceX96, initTick: n.tick });
    }
    for (const e of batch.events) this.events.set(`${e.blockNumber}:${e.logIndex}`, e);
    for (const b of batch.blocks) this.blocks.set(b.number, b.hash);
    this.checkpoint = batch.checkpoint;
  }

  async rollbackTo(checkpoint: Checkpoint | null) {
    const keep = checkpoint ? checkpoint.blockNumber : -1n;
    for (const [k, e] of this.events) if (e.blockNumber > keep) this.events.delete(k);
    for (const [k, p] of this.pools) if (p.createdBlock > keep) this.pools.delete(k);
    for (const n of this.blocks.keys()) if (n > keep) this.blocks.delete(n);
    this.checkpoint = checkpoint;
  }
}
