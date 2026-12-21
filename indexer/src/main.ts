import postgres from 'postgres';
import { ELYSIUM } from './chain.js';
import { loadConfig } from './config.js';
import { rebuildHourly } from './metrics.js';
import { migrate } from './migrate.js';
import { PgStore } from './pg-store.js';
import { syncPositionsStep } from './positions.js';
import { makeClient, rpcReader } from './rpc.js';
import { refreshPoolState, refreshPrices, syncTokenLogos, syncTokens } from './state.js';
import {
  clearProgress, getProgress, refreshPoolTvl, refreshTokenStats, refreshVolume24h, revaluePools, setProgress, touchedPools,
} from './stats.js';
import { syncStep } from './sync.js';
import { decodeLog } from './decode.js';
import type { RawLog } from './types.js';
import { readV3Logs, V3Registry, v3CatchUp, v3Decoder } from './v3.js';

const cfg = loadConfig();
const sql = postgres(cfg.databaseUrl, { onnotice: () => {} });
const client = makeClient({ url: cfg.rpcUrl, authorization: cfg.rpcAuthorization });

const chainId = await client.getChainId();
if (chainId !== cfg.chainId) throw new Error(`RPC is chain ${chainId}, expected ${cfg.chainId}`);

await migrate(sql);
const store = new PgStore(sql, cfg.chainId);
// Uniswap v3 rides along with v4: same block ranges, same tables, pool id = pool address.
const v3 = await V3Registry.load(sql, cfg.chainId);
const catchUp = await v3CatchUp(sql, client, store, cfg.chainId, v3, ELYSIUM.v3Factory, cfg.startBlock);
const v3Found = await catchUp.pools();
console.log(`v3: ${v3.fees.size} pools known${v3Found ? `, ${v3Found} added from history` : ''}`);
const decodeV3 = v3Decoder(v3, ELYSIUM.v3Factory);
const poolManager = ELYSIUM.poolManager.toLowerCase();
const decode = (log: RawLog, t: bigint) => (log.address.toLowerCase() === poolManager ? decodeLog(log, t) : decodeV3(log, t));
const chain = rpcReader(client, ELYSIUM.poolManager, (a, b) => readV3Logs(client, ELYSIUM.v3Factory, a, b));

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stopping = true));

// A block range can hold more logs than a provider or the HTTP client will return in one answer.
// After any failed step the range is halved; after a good one it grows back toward the configured size.
const shrink = (r: bigint) => (r > 1n ? r / 2n : 1n);
const grow = (r: bigint, max: bigint) => (r >= max ? max : r + r / 4n + 1n > max ? max : r + r / 4n + 1n);
let logRange = cfg.logRange;
let positionsRange = 5_000n;

// Position ownership is read by its own loop, so it never holds the pool sync back.
const positionsLoop = (async () => {
  while (!stopping) {
    try {
      const more = await syncPositionsStep(sql, client, cfg.chainId, { startBlock: cfg.startBlock, range: positionsRange, lag: 3_000n });
      positionsRange = grow(positionsRange, 5_000n);
      if (!more) await new Promise((res) => setTimeout(res, 15_000));
    } catch (err) {
      positionsRange = shrink(positionsRange);
      console.error(`positions step failed, retrying with ${positionsRange} blocks:`, err instanceof Error ? err.message.split('\n')[0] : err);
      await new Promise((res) => setTimeout(res, 5_000));
    }
  }
})();

// v3 events behind the main checkpoint are filled in by their own loop. When it finishes, pool state and
// hourly aggregates are rebuilt once, because those events are older than what the main loop watches.
let v3Done = false;
const v3Loop = (async () => {
  let range = 10_000n;
  let worked = false;
  while (!stopping) {
    try {
      if (!(await catchUp.eventsStep(range))) break;
      worked = true;
      range = grow(range, 10_000n);
    } catch (err) {
      range = shrink(range);
      console.error(`v3 catch-up step failed, retrying with ${range} blocks:`, err instanceof Error ? err.message.split('\n')[0] : err);
      await new Promise((res) => setTimeout(res, 5_000));
    }
  }
  if (worked && !stopping) { v3Done = true; console.log('v3: catch-up finished'); }
})();

let lastLog = 0;
// Hourly aggregates are stale from this time on (unix seconds) and get rebuilt at most every 30 s.
// On start, redo the newest stored hour onwards: a previous run may have stopped before its last rebuild.
const [{ h }] = await sql`SELECT extract(epoch FROM max(hour))::bigint::text AS h FROM pool_hourly WHERE chain_id = ${cfg.chainId}`;
let staleFrom: bigint | null = BigInt(h ?? '0');
let lastHourly = 0;
// Pool state is current up to this block; undefined = recompute all pools (first pass after a start).
let stateBlock: bigint | undefined;
let lastDerived = 0;
// Pool statistics (TVL, 24 h volume) are only kept once the indexer has caught up with the chain.
// `statsQueue` holds pools still to recompute for the pass that ends at `statsTarget`.
let statsQueue: string[] = [];
let statsTarget: bigint | undefined;
let lastVolume = 0;
let lastRevalue = 0;
const markStale = (t: bigint) => (staleFrom = staleFrom === null || t < staleFrom ? t : staleFrom);
while (!stopping) {
  try {
    const r = await syncStep(chain, store, { ...cfg, logRange, decode });
    if (v3Done) {
      v3Done = false;
      stateBlock = undefined;
      lastDerived = 0;
      markStale(0n);
    }
    logRange = grow(logRange, cfg.logRange);
    if (r.firstSwapTime !== undefined) markStale(r.firstSwapTime);
    if (r.status === 'rolled_back') {
      console.warn('reorg: rolled back to', r.checkpoint?.blockNumber ?? 'start');
      markStale(BigInt(Math.floor(Date.now() / 1000) - 86_400)); // reorgs are minutes deep; a day is a safe margin
    }
    if (staleFrom !== null && (r.status === 'synced' || Date.now() - lastHourly > 30_000)) {
      await rebuildHourly(sql, cfg.chainId, new Date(Number(staleFrom) * 1000));
      staleFrom = null;
      lastHourly = Date.now();
    }
    // Derived state: pool price and in-range liquidity, token metadata, USD prices.
    // Rarely while catching up with history, where it only slows the backfill down.
    if (r.status === 'rolled_back') {
      stateBlock = undefined; // recompute every pool after a reorg
      statsQueue = [];
      statsTarget = undefined;
      await clearProgress(sql, cfg.chainId, 'pool_stats');
    }
    if (r.checkpoint && r.status !== 'rolled_back' && Date.now() - lastDerived > (r.status === 'synced' ? 10_000 : 300_000)) {
      const upTo = r.checkpoint.blockNumber;
      await refreshPoolState(sql, cfg.chainId, stateBlock);
      await syncTokens(sql, client, cfg.chainId);
      // Logos are cosmetic: a failed read must never hold the indexer back.
      await syncTokenLogos(sql, client, cfg.chainId).catch((e) => console.warn('token logos:', e instanceof Error ? e.message : e));
      await refreshPrices(sql, cfg.chainId, upTo);
      stateBlock = upTo;
      lastDerived = Date.now();
    }
    if (r.status === 'synced' && r.checkpoint && stateBlock !== undefined) {
      if (!statsQueue.length && statsTarget === undefined) {
        statsQueue = await touchedPools(sql, cfg.chainId, await getProgress(sql, cfg.chainId, 'pool_stats'));
        statsTarget = stateBlock;
      }
      const started = Date.now();
      while (statsQueue.length && Date.now() - started < 3_000) {
        await refreshPoolTvl(sql, cfg.chainId, statsQueue.splice(0, 500));
      }
      if (!statsQueue.length && statsTarget !== undefined) {
        await setProgress(sql, cfg.chainId, 'pool_stats', statsTarget);
        statsTarget = undefined;
        if (Date.now() - lastVolume > 30_000) {
          await refreshVolume24h(sql, cfg.chainId);
          lastVolume = Date.now();
        }
        if (Date.now() - lastRevalue > 600_000) {
          await revaluePools(sql, cfg.chainId);
          await refreshTokenStats(sql, cfg.chainId);
          lastRevalue = Date.now();
        }
      }
    }
    if (r.status === 'synced') await new Promise((res) => setTimeout(res, cfg.pollMs));
    if (Date.now() - lastLog > 10_000) {
      lastLog = Date.now();
      console.log(`${r.status} at block ${r.checkpoint?.blockNumber ?? '-'}`);
    }
  } catch (err) {
    logRange = shrink(logRange);
    console.error(`sync step failed, retrying with ${logRange} blocks:`, err instanceof Error ? err.message.split('\n')[0] : err);
    await new Promise((res) => setTimeout(res, 500));
  }
}
if (staleFrom !== null) await rebuildHourly(sql, cfg.chainId, new Date(Number(staleFrom) * 1000));
await positionsLoop;
await v3Loop;
await sql.end();
