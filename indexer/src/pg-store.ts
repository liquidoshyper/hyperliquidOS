import type { Sql } from 'postgres';
import type { Batch, Checkpoint, Hex, Store } from './types.js';

const ts = (unixSeconds: bigint) => new Date(Number(unixSeconds) * 1000);
const CHUNK = 1000;
const num = (v: bigint | undefined) => (v === undefined ? null : v.toString());

export class PgStore implements Store {
  constructor(
    private sql: Sql,
    private chainId: number,
  ) {}

  async getCheckpoint(): Promise<Checkpoint | null> {
    const rows = await this.sql`
      SELECT block_number::text AS n, block_hash AS h FROM indexer_checkpoints WHERE chain_id = ${this.chainId}`;
    return rows.length ? { blockNumber: BigInt(rows[0].n), blockHash: rows[0].h as Hex } : null;
  }

  async getRecentBlocks(from: bigint, limit: number) {
    const rows = await this.sql`
      SELECT block_number::text AS n, block_hash AS h FROM indexed_blocks
      WHERE chain_id = ${this.chainId} AND block_number <= ${from.toString()}
      ORDER BY block_number DESC LIMIT ${limit}`;
    return rows.map((r) => ({ number: BigInt(r.n), hash: r.h as Hex }));
  }

  async applyBatch(batch: Batch): Promise<void> {
    const c = this.chainId;
    await this.sql.begin(async (sql) => {
      // Multi-row inserts: one round trip per 1,000 rows instead of one per row.
      for (let i = 0; i < batch.pools.length; i += CHUNK) {
        const rows = batch.pools.slice(i, i + CHUNK).map((p) => ({
          chain_id: c, pool_id: p.poolId, currency0: p.currency0, currency1: p.currency1, fee: p.fee,
          tick_spacing: p.tickSpacing, hooks: p.hooks, init_sqrt_price_x96: num(p.initSqrtPriceX96), init_tick: p.initTick,
          created_block: p.createdBlock.toString(), created_block_hash: p.createdBlockHash, created_tx: p.createdTx,
          created_at: ts(p.createdAt),
        }));
        await sql`INSERT INTO pools ${sql(rows)} ON CONFLICT (chain_id, pool_id) DO NOTHING`;
      }
      for (let i = 0; i < batch.events.length; i += CHUNK) {
        const rows = batch.events.slice(i, i + CHUNK).map((e) => ({
          chain_id: c, block_number: e.blockNumber.toString(), log_index: e.logIndex, block_hash: e.blockHash,
          block_time: ts(e.blockTime), tx_hash: e.txHash, pool_id: e.poolId, kind: e.kind, sender: e.sender,
          amount0: num(e.amount0), amount1: num(e.amount1), sqrt_price_x96: num(e.sqrtPriceX96), liquidity: num(e.liquidity),
          tick: e.tick ?? null, fee: e.fee ?? null, tick_lower: e.tickLower ?? null, tick_upper: e.tickUpper ?? null,
          liquidity_delta: num(e.liquidityDelta), salt: e.salt ?? null,
        }));
        await sql`INSERT INTO pool_events ${sql(rows)} ON CONFLICT (chain_id, block_number, log_index) DO NOTHING`;
      }
      for (let i = 0; i < batch.blocks.length; i += CHUNK) {
        const rows = batch.blocks.slice(i, i + CHUNK).map((b) => ({
          chain_id: c, block_number: b.number.toString(), block_hash: b.hash.toLowerCase(), block_time: ts(b.timestamp),
        }));
        await sql`
          INSERT INTO indexed_blocks ${sql(rows)}
          ON CONFLICT (chain_id, block_number) DO UPDATE SET block_hash = EXCLUDED.block_hash, block_time = EXCLUDED.block_time`;
      }
      await sql`
        INSERT INTO indexer_checkpoints (chain_id, block_number, block_hash)
        VALUES (${c}, ${batch.checkpoint.blockNumber.toString()}, ${batch.checkpoint.blockHash.toLowerCase()})
        ON CONFLICT (chain_id) DO UPDATE
          SET block_number = EXCLUDED.block_number, block_hash = EXCLUDED.block_hash, updated_at = now()`;
    });
  }

  async rollbackTo(checkpoint: Checkpoint | null): Promise<void> {
    const c = this.chainId;
    const keep = checkpoint ? checkpoint.blockNumber.toString() : '-1';
    await this.sql.begin(async (sql) => {
      await sql`DELETE FROM pool_events WHERE chain_id = ${c} AND block_number > ${keep}`;
      await sql`DELETE FROM pools WHERE chain_id = ${c} AND created_block > ${keep}`;
      await sql`DELETE FROM indexed_blocks WHERE chain_id = ${c} AND block_number > ${keep}`;
      if (checkpoint) {
        await sql`
          UPDATE indexer_checkpoints SET block_number = ${keep}, block_hash = ${checkpoint.blockHash.toLowerCase()},
            updated_at = now() WHERE chain_id = ${c}`;
      } else {
        await sql`DELETE FROM indexer_checkpoints WHERE chain_id = ${c}`;
      }
    });
  }
}
