import { decodeEventLog } from 'viem';
import { poolManagerEvents } from './abi.js';
import type { Hex, PoolEventRow, PoolInit, PoolRow, RawLog } from './types.js';

const lower = (h: string) => h.toLowerCase() as Hex;

export type Decoded =
  | { type: 'pool'; row: PoolRow }
  | { type: 'event'; row: PoolEventRow }
  | { type: 'init'; row: PoolInit }
  | null;

/** Turn one PoolManager log into a row. Unknown events return null. */
export function decodeLog(log: RawLog, blockTime: bigint): Decoded {
  if (log.topics.length === 0) return null;
  let ev;
  try {
    ev = decodeEventLog({ abi: poolManagerEvents, topics: log.topics as [Hex, ...Hex[]], data: log.data });
  } catch {
    return null; // an event this indexer does not track (e.g. Transfer, ProtocolFeeUpdated)
  }
  const base = {
    blockNumber: log.blockNumber,
    logIndex: log.logIndex,
    blockHash: lower(log.blockHash),
    blockTime,
    txHash: lower(log.transactionHash),
  };
  switch (ev.eventName) {
    case 'Initialize':
      return {
        type: 'pool',
        row: {
          poolId: lower(ev.args.id),
          currency0: lower(ev.args.currency0),
          currency1: lower(ev.args.currency1),
          fee: ev.args.fee,
          tickSpacing: ev.args.tickSpacing,
          hooks: lower(ev.args.hooks),
          initSqrtPriceX96: ev.args.sqrtPriceX96,
          initTick: ev.args.tick,
          createdBlock: log.blockNumber,
          createdBlockHash: lower(log.blockHash),
          createdTx: lower(log.transactionHash),
          createdAt: blockTime,
        },
      };
    case 'Swap':
      return {
        type: 'event',
        row: {
          ...base,
          poolId: lower(ev.args.id),
          kind: 'swap',
          sender: lower(ev.args.sender),
          amount0: ev.args.amount0,
          amount1: ev.args.amount1,
          sqrtPriceX96: ev.args.sqrtPriceX96,
          liquidity: ev.args.liquidity,
          tick: ev.args.tick,
          fee: ev.args.fee,
        },
      };
    case 'ModifyLiquidity':
      return {
        type: 'event',
        row: {
          ...base,
          poolId: lower(ev.args.id),
          kind: 'modify_liquidity',
          sender: lower(ev.args.sender),
          tickLower: ev.args.tickLower,
          tickUpper: ev.args.tickUpper,
          liquidityDelta: ev.args.liquidityDelta,
          salt: lower(ev.args.salt),
        },
      };
    case 'Donate':
      return {
        type: 'event',
        row: {
          ...base,
          poolId: lower(ev.args.id),
          kind: 'donate',
          sender: lower(ev.args.sender),
          amount0: ev.args.amount0,
          amount1: ev.args.amount1,
        },
      };
  }
}
