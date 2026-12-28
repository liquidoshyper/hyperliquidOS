import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, keccak256, toHex } from 'viem';
import { poolManagerEvents } from '../src/abi.js';
import { decodeLog } from '../src/decode.js';
import { MemoryStore } from '../src/memory-store.js';
import { syncStep } from '../src/sync.js';
import type { BlockRef, ChainReader, Hex, RawLog } from '../src/types.js';

const PM = '0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1' as Hex;
const POOL = ('0x' + 'ab'.repeat(32)) as Hex;
const SENDER = '0x1111111111111111111111111111111111111111' as Hex;
const TOKEN = '0x21b49410d4D57B2dD4BaC12742566946d4bbDA08' as Hex;
const ZERO = '0x0000000000000000000000000000000000000000' as Hex;

/** A fake chain whose blocks can be replaced to simulate a reorg. */
class FakeChain implements ChainReader {
  blocks: BlockRef[] = [];
  logs: RawLog[] = [];
  calls = 0;

  extend(count: number, fork = 'a') {
    for (let i = 0; i < count; i++) {
      const number = BigInt(this.blocks.length);
      const parentHash = number === 0n ? (('0x' + '00'.repeat(32)) as Hex) : this.blocks[Number(number) - 1].hash;
      this.blocks.push({ number, parentHash, hash: keccak256(toHex(`${fork}:${number}:${parentHash}`)), timestamp: 1_800_000_000n + number });
    }
  }
  /** Drop every block above `keep` and its logs. */
  truncate(keep: number) {
    this.blocks.length = keep + 1;
    this.logs = this.logs.filter((l) => l.blockNumber <= BigInt(keep));
  }
  addLog(block: number, logIndex: number, topics: Hex[], data: Hex) {
    this.logs.push({ address: PM, topics: topics as RawLog['topics'], data, blockNumber: BigInt(block), blockHash: this.blocks[block].hash, transactionHash: keccak256(toHex(`tx:${block}:${logIndex}`)), logIndex });
  }
  async getBlockNumber() { return BigInt(this.blocks.length - 1); }
  async getBlock(n: bigint) {
    const b = this.blocks[Number(n)];
    if (!b) throw new Error('block not found');
    return b;
  }
  async getLogs(from: bigint, to: bigint) {
    this.calls++;
    return this.logs.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
  }
}

const initialize = () => ({
  topics: encodeEventTopics({ abi: poolManagerEvents, eventName: 'Initialize', args: { id: POOL, currency0: ZERO, currency1: TOKEN } }) as Hex[],
  data: encodeAbiParameters(
    [{ type: 'uint24' }, { type: 'int24' }, { type: 'address' }, { type: 'uint160' }, { type: 'int24' }],
    [8388608, 200, SENDER, 385350023123796245667272766987274n, 169800],
  ),
});
const swap = (amount0: bigint, amount1: bigint) => ({
  topics: encodeEventTopics({ abi: poolManagerEvents, eventName: 'Swap', args: { id: POOL, sender: SENDER } }) as Hex[],
  data: encodeAbiParameters(
    [{ type: 'int128' }, { type: 'int128' }, { type: 'uint160' }, { type: 'uint128' }, { type: 'int24' }, { type: 'uint24' }],
    [amount0, amount1, 385341878211265146627291552924593n, 205600513195795932137885n, -169799, 10000],
  ),
});
const modify = (delta: bigint) => ({
  topics: encodeEventTopics({ abi: poolManagerEvents, eventName: 'ModifyLiquidity', args: { id: POOL, sender: SENDER } }) as Hex[],
  data: encodeAbiParameters(
    [{ type: 'int24' }, { type: 'int24' }, { type: 'int256' }, { type: 'bytes32' }],
    [-887200, 887200, delta, ('0x' + '00'.repeat(32)) as Hex],
  ),
});

const opts = { startBlock: 0n, logRange: 10n, reorgDepth: 64 };

async function runUntilSynced(chain: ChainReader, store: MemoryStore) {
  for (let i = 0; i < 1000; i++) if ((await syncStep(chain, store, opts)).status === 'synced') return;
  throw new Error('did not sync');
}

test('decodes signed amounts and negative ticks exactly', () => {
  const chain = new FakeChain();
  chain.extend(1);
  const s = swap(-(2n ** 100n), 2n ** 90n);
  chain.addLog(0, 0, s.topics, s.data);
  const d = decodeLog(chain.logs[0], 123n);
  assert.equal(d?.type, 'event');
  if (d?.type !== 'event') return;
  assert.equal(d.row.kind, 'swap');
  assert.equal(d.row.amount0, -(2n ** 100n));
  assert.equal(d.row.amount1, 2n ** 90n);
  assert.equal(d.row.tick, -169799);
  assert.equal(d.row.fee, 10000);
  assert.equal(d.row.blockTime, 123n);
});

test('ignores events it does not track', () => {
  const chain = new FakeChain();
  chain.extend(1);
  chain.addLog(0, 0, [keccak256(toHex('SomethingElse(uint256)'))], '0x');
  assert.equal(decodeLog(chain.logs[0], 1n), null);
});

test('backfills in ranges, then follows new blocks', async () => {
  const chain = new FakeChain();
  chain.extend(35);
  const i = initialize();
  chain.addLog(3, 0, i.topics, i.data);
  const m = modify(10n ** 21n);
  chain.addLog(3, 1, m.topics, m.data);
  const s = swap(-5n, 7n);
  chain.addLog(27, 0, s.topics, s.data);

  const store = new MemoryStore();
  await runUntilSynced(chain, store);
  assert.equal(chain.calls, 4); // 35 blocks in ranges of 10
  assert.equal(store.checkpoint?.blockNumber, 34n);
  assert.equal(store.pools.size, 1);
  assert.equal(store.pools.get(POOL)?.fee, 8388608);
  assert.equal(store.pools.get(POOL)?.currency1, TOKEN.toLowerCase());
  assert.equal(store.events.size, 2);

  chain.extend(3);
  const s2 = swap(9n, -4n);
  chain.addLog(36, 0, s2.topics, s2.data);
  await runUntilSynced(chain, store);
  assert.equal(store.checkpoint?.blockNumber, 37n);
  assert.equal(store.events.size, 3);
});

test('re-running a range does not duplicate rows', async () => {
  const chain = new FakeChain();
  chain.extend(8);
  const s = swap(1n, -1n);
  chain.addLog(5, 0, s.topics, s.data);
  const store = new MemoryStore();
  await runUntilSynced(chain, store);
  store.checkpoint = null; // simulate a crash that lost the checkpoint
  await runUntilSynced(chain, store);
  assert.equal(store.events.size, 1);
});

test('rolls back to the common ancestor after a reorg and re-reads', async () => {
  const chain = new FakeChain();
  chain.extend(25);
  const i = initialize();
  chain.addLog(22, 0, i.topics, i.data); // pool created in a block that will be orphaned
  const s = swap(1n, -1n);
  chain.addLog(12, 0, s.topics, s.data); // survives
  const s2 = swap(2n, -2n);
  chain.addLog(23, 0, s2.topics, s2.data); // orphaned

  const store = new MemoryStore();
  await runUntilSynced(chain, store);
  assert.equal(store.pools.size, 1);
  assert.equal(store.events.size, 2);

  chain.truncate(20); // blocks 21..24 are replaced
  chain.extend(6, 'b');
  const s3 = swap(3n, -3n);
  chain.addLog(24, 0, s3.topics, s3.data);

  const r = await syncStep(chain, store, opts);
  assert.equal(r.status, 'rolled_back');
  assert.equal(store.checkpoint?.blockNumber, 19n); // newest remembered block still on the chain
  assert.equal(store.pools.size, 0);
  assert.equal(store.events.size, 1);

  await runUntilSynced(chain, store);
  assert.equal(store.checkpoint?.blockNumber, 26n);
  assert.equal(store.checkpoint?.blockHash, chain.blocks[26].hash);
  assert.equal(store.pools.size, 0);
  assert.deepEqual([...store.events.values()].map((e) => e.amount0).sort(), [1n, 3n]);
});

test('deep blocks use the timestamp carried by the log instead of fetching headers', async () => {
  const chain = new FakeChain();
  chain.extend(400);
  for (const b of [5, 6, 7, 398]) {
    const s = swap(1n, -1n);
    chain.addLog(b, 0, s.topics, s.data);
    chain.logs[chain.logs.length - 1].blockTimestamp = 42n + BigInt(b);
  }
  let headerFetches = 0;
  const counted: ChainReader = {
    getBlockNumber: () => chain.getBlockNumber(),
    getLogs: (a, b) => chain.getLogs(a, b),
    getBlock: (n) => { headerFetches++; return chain.getBlock(n); },
  };
  const store = new MemoryStore();
  await syncStep(counted, store, { startBlock: 0n, logRange: 400n, reorgDepth: 64 });
  assert.equal(headerFetches, 2); // the range's last block and block 398, which is near the head
  const times = [...store.events.values()].map((e) => e.blockTime).sort();
  assert.deepEqual(times, [47n, 48n, 49n, chain.blocks[398].timestamp].sort());
});

test('a failing RPC is not a reorg: nothing is rolled back', async () => {
  const chain = new FakeChain();
  chain.extend(35);
  const i = initialize();
  chain.addLog(3, 0, i.topics, i.data);
  const store = new MemoryStore();
  await runUntilSynced(chain, store);
  const before = await store.getCheckpoint();

  const down: ChainReader = {
    getBlockNumber: () => chain.getBlockNumber(),
    getBlock: () => Promise.reject(new Error('RPC Request failed.')),
    getLogs: (a, b) => chain.getLogs(a, b),
  };
  for (let n = 0; n < 5; n++) await assert.rejects(syncStep(down, store, opts), /RPC Request failed/);
  assert.deepEqual(await store.getCheckpoint(), before);
  assert.equal(store.pools.size, 1);
});

test('a reorg deeper than the remembered blocks stops instead of wiping history', async () => {
  const chain = new FakeChain();
  chain.extend(35);
  const i = initialize();
  chain.addLog(3, 0, i.topics, i.data);
  const store = new MemoryStore();
  await runUntilSynced(chain, store);
  const before = await store.getCheckpoint();

  chain.truncate(-1);
  chain.extend(40, 'b');
  await assert.rejects(syncStep(chain, store, opts), /refusing to roll back to the start/);
  assert.deepEqual(await store.getCheckpoint(), before);
  assert.equal(store.pools.size, 1);
});
