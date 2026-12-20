import type { Sql } from 'postgres';
import type { Batch, Checkpoint, Hex, Store } from './types.js';

const ts = (unixSeconds: bigint) => new Date(Number(unixSeconds) * 1000);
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
      for (const p of batch.pools) {
        await sql`
          INSERT INTO pools (chain_id, pool_id, currency0, currency1, fee, tick_spacing, hooks,
            init_sqrt_price_x96, init_tick, created_block, created_block_hash, created_tx, created_at)
          VALUES (${c}, ${p.poolId}, ${p.currency0}, ${p.currency1}, ${p.fee}, ${p.tickSpacing}, ${p.hooks},
            ${num(p.initSqrtPriceX96)}, ${p.initTick}, ${p.createdBlock.toString()}, ${p.createdBlockHash},
            ${p.createdTx}, ${ts(p.createdAt)})
          ON CONFLICT (chain_id, pool_id) DO NOTHING`;
      }
      for (const e of batch.events) {
        await sql`
          INSERT INTO pool_events (chain_id, block_number, log_index, block_hash, block_time, tx_hash, pool_id,
            kind, sender, amount0, amount1, sqrt_price_x96, liquidity, tick, fee, tick_lower, tick_upper,
            liquidity_delta, salt)
          VALUES (${c}, ${e.blockNumber.toString()}, ${e.logIndex}, ${e.blockHash}, ${ts(e.blockTime)}, ${e.txHash},
            ${e.poolId}, ${e.kind}, ${e.sender}, ${num(e.amount0)}, ${num(e.amount1)}, ${num(e.sqrtPriceX96)},
            ${num(e.liquidity)}, ${e.tick ?? null}, ${e.fee ?? null}, ${e.tickLower ?? null}, ${e.tickUpper ?? null},
            ${num(e.liquidityDelta)}, ${e.salt ?? null})
          ON CONFLICT (chain_id, block_number, log_index) DO NOTHING`;
      }
      for (const b of batch.blocks) {
        await sql`
          INSERT INTO indexed_blocks (chain_id, block_number, block_hash, block_time)
          VALUES (${c}, ${b.number.toString()}, ${b.hash.toLowerCase()}, ${ts(b.timestamp)})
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
