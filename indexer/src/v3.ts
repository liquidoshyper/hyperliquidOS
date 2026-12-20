import type { Sql } from 'postgres';
import { decodeEventLog, encodeEventTopics, parseAbi, type PublicClient } from 'viem';
import type { Decoded } from './decode.js';
import { rawLogs } from './rpc.js';
import type { PgStore } from './pg-store.js';
import { getProgress, setProgress } from './stats.js';
import type { Hex, PoolEventRow, PoolInit, PoolRow, RawLog } from './types.js';

// Uniswap v3: one contract per pool, created by the factory. A v3 pool is stored with its address as pool id.
const factoryEvents = parseAbi(['event PoolCreated(address indexed token0, address indexed token1, uint24 indexed fee, int24 tickSpacing, address pool)']);
const poolEvents = parseAbi([
  'event Initialize(uint160 sqrtPriceX96, int24 tick)',
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
  'event Mint(address sender, address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
  'event Burn(address indexed owner, int24 indexed tickLower, int24 indexed tickUpper, uint128 amount, uint256 amount0, uint256 amount1)',
]);
const POOL_TOPICS = poolEvents.map((e) => encodeEventTopics({ abi: [e] })[0]) as Hex[];
const ZERO = '0x0000000000000000000000000000000000000000' as Hex;
const lower = (h: string) => h.toLowerCase() as Hex;

/** The v3 pools known so far, with their fee. Other protocols reuse v3's event shapes, so only these addresses count. */
export class V3Registry {
  fees = new Map<string, number>();
  static async load(sql: Sql, chainId: number): Promise<V3Registry> {
    const r = new V3Registry();
    for (const row of await sql`SELECT pool_id, fee FROM pools WHERE chain_id = ${chainId} AND protocol = 'v3'`) r.fees.set(row.pool_id, row.fee);
    return r;
  }
}

/** Factory logs, plus every log anywhere that has one of the v3 pool event signatures. */
export async function readV3Logs(client: PublicClient, factory: Hex, fromBlock: bigint, toBlock: bigint): Promise<RawLog[]> {
  const [created, pool] = await Promise.all([
    rawLogs(client, fromBlock, toBlock, { address: factory }),
    rawLogs(client, fromBlock, toBlock, { topics: [POOL_TOPICS] }),
  ]);
  return [...created, ...pool];
}

/** Decoder for the logs `readV3Logs` returns. Pools are added to the registry as their creation is seen. */
export function v3Decoder(registry: V3Registry, factory: Hex): (log: RawLog, blockTime: bigint) => Decoded {
  const f = lower(factory);
  return (log, blockTime) => {
    if (log.topics.length === 0) return null;
    const address = lower(log.address);
    const topics = log.topics as [Hex, ...Hex[]];
    if (address === f) {
      let ev;
      try { ev = decodeEventLog({ abi: factoryEvents, topics, data: log.data }); } catch { return null; }
      const poolId = lower(ev.args.pool);
      registry.fees.set(poolId, ev.args.fee);
      return {
        type: 'pool',
        row: {
          poolId, currency0: lower(ev.args.token0), currency1: lower(ev.args.token1), fee: ev.args.fee, tickSpacing: ev.args.tickSpacing,
          hooks: ZERO, initSqrtPriceX96: 0n, initTick: 0, createdBlock: log.blockNumber, createdBlockHash: lower(log.blockHash),
          createdTx: lower(log.transactionHash), createdAt: blockTime, protocol: 'v3',
        },
      };
    }
    const fee = registry.fees.get(address);
    if (fee === undefined) return null; // a look-alike event from some other protocol
    let ev;
    try { ev = decodeEventLog({ abi: poolEvents, topics, data: log.data }); } catch { return null; }
    const base = { blockNumber: log.blockNumber, logIndex: log.logIndex, blockHash: lower(log.blockHash), blockTime, txHash: lower(log.transactionHash), poolId: address };
    switch (ev.eventName) {
      case 'Initialize':
        return { type: 'init', row: { poolId: address, sqrtPriceX96: ev.args.sqrtPriceX96, tick: ev.args.tick } };
      case 'Swap':
        // v3 reports what the pool gained; v4 (and these tables) report what the swapper gained. Flip the signs.
        return { type: 'event', row: { ...base, kind: 'swap', sender: lower(ev.args.sender), amount0: -ev.args.amount0, amount1: -ev.args.amount1, sqrtPriceX96: ev.args.sqrtPriceX96, liquidity: ev.args.liquidity, tick: ev.args.tick, fee } };
      case 'Mint':
        return { type: 'event', row: { ...base, kind: 'modify_liquidity', sender: lower(ev.args.owner), tickLower: ev.args.tickLower, tickUpper: ev.args.tickUpper, liquidityDelta: ev.args.amount } };
      case 'Burn':
        return { type: 'event', row: { ...base, kind: 'modify_liquidity', sender: lower(ev.args.owner), tickLower: ev.args.tickLower, tickUpper: ev.args.tickUpper, liquidityDelta: -ev.args.amount } };
    }
  };
}

const sortLogs = (logs: RawLog[]) => logs.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));

async function writeDecoded(client: PublicClient, store: PgStore, decode: (log: RawLog, t: bigint) => Decoded, logs: RawLog[]): Promise<number> {
  const pools: PoolRow[] = [], events: PoolEventRow[] = [], inits: PoolInit[] = [];
  const times = new Map<bigint, bigint>();
  for (const log of sortLogs(logs)) {
    let t = log.blockTimestamp ?? times.get(log.blockNumber);
    if (t === undefined) { t = (await client.getBlock({ blockNumber: log.blockNumber })).timestamp; times.set(log.blockNumber, t); }
    const d = decode(log, t);
    if (d?.type === 'pool') pools.push(d.row);
    else if (d?.type === 'event') events.push(d.row);
    else if (d?.type === 'init') inits.push(d.row);
  }
  if (pools.length || events.length || inits.length) await store.applyExtra({ pools, events, inits });
  return pools.length + events.length;
}

export interface V3CatchUp {
  /** Reads every v3 pool created up to the target. Must finish before the main loop starts, so no pool's events are dropped. */
  pools(): Promise<number>;
  /** One range of v3 pool events below the target. Resolves false when there is nothing left. */
  eventsStep(range: bigint): Promise<boolean>;
}

/**
 * The main loop only reads v3 from its checkpoint onwards. When v3 support arrives on a database that is
 * already part-way through history, this fills in the blocks behind that checkpoint. Deep history only, so no reorg handling.
 */
export async function v3CatchUp(sql: Sql, client: PublicClient, store: PgStore, chainId: number, registry: V3Registry, factory: Hex, startBlock: bigint): Promise<V3CatchUp> {
  let target = await getProgress(sql, chainId, 'v3_target');
  if (target === undefined) {
    const cp = await store.getCheckpoint();
    target = cp ? cp.blockNumber : startBlock - 1n;
    await setProgress(sql, chainId, 'v3_target', target);
  }
  const end = target;
  const decode = v3Decoder(registry, factory);
  return {
    async pools() {
      let from = ((await getProgress(sql, chainId, 'v3_pools')) ?? startBlock - 1n) + 1n;
      let found = 0;
      while (from <= end) {
        const to = from + 9_999n > end ? end : from + 9_999n;
        found += await writeDecoded(client, store, decode, await rawLogs(client, from, to, { address: factory }));
        await setProgress(sql, chainId, 'v3_pools', to);
        from = to + 1n;
      }
      return found;
    },
    async eventsStep(range) {
      const from = ((await getProgress(sql, chainId, 'v3_events')) ?? startBlock - 1n) + 1n;
      if (from > end) return false;
      const to = from + range - 1n > end ? end : from + range - 1n;
      await writeDecoded(client, store, decode, await rawLogs(client, from, to, { topics: [POOL_TOPICS] }));
      await setProgress(sql, chainId, 'v3_events', to);
      return true;
    },
  };
}
