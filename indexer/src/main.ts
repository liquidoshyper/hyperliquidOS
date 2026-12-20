import postgres from 'postgres';
import { ELYSIUM } from './chain.js';
import { loadConfig } from './config.js';
import { rebuildHourly } from './metrics.js';
import { migrate } from './migrate.js';
import { PgStore } from './pg-store.js';
import { makeClient, rpcReader } from './rpc.js';
import { refreshPoolState, refreshPrices, syncTokens } from './state.js';
import { syncStep } from './sync.js';

const cfg = loadConfig();
const sql = postgres(cfg.databaseUrl, { onnotice: () => {} });
const client = makeClient({ url: cfg.rpcUrl, authorization: cfg.rpcAuthorization });

const chainId = await client.getChainId();
if (chainId !== cfg.chainId) throw new Error(`RPC is chain ${chainId}, expected ${cfg.chainId}`);

await migrate(sql);
const store = new PgStore(sql, cfg.chainId);
const chain = rpcReader(client, ELYSIUM.poolManager);

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => (stopping = true));

let lastLog = 0;
// Hourly aggregates are stale from this time on (unix seconds) and get rebuilt at most every 30 s.
// On start, redo the newest stored hour onwards: a previous run may have stopped before its last rebuild.
const [{ h }] = await sql`SELECT extract(epoch FROM max(hour))::bigint::text AS h FROM pool_hourly WHERE chain_id = ${cfg.chainId}`;
let staleFrom: bigint | null = BigInt(h ?? '0');
let lastHourly = 0;
// Pool state is current up to this block; undefined = recompute all pools (first pass after a start).
let stateBlock: bigint | undefined;
let lastDerived = 0;
const markStale = (t: bigint) => (staleFrom = staleFrom === null || t < staleFrom ? t : staleFrom);
while (!stopping) {
  try {
    const r = await syncStep(chain, store, cfg);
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
    if (r.status === 'rolled_back') stateBlock = undefined; // recompute every pool after a reorg
    if (r.checkpoint && r.status !== 'rolled_back' && Date.now() - lastDerived > (r.status === 'synced' ? 5_000 : 30_000)) {
      const upTo = r.checkpoint.blockNumber;
      await refreshPoolState(sql, cfg.chainId, stateBlock);
      await syncTokens(sql, client, cfg.chainId);
      await refreshPrices(sql, cfg.chainId, upTo);
      stateBlock = upTo;
      lastDerived = Date.now();
    }
    if (r.status === 'synced') await new Promise((res) => setTimeout(res, cfg.pollMs));
    if (Date.now() - lastLog > 10_000) {
      lastLog = Date.now();
      console.log(`${r.status} at block ${r.checkpoint?.blockNumber ?? '-'}`);
    }
  } catch (err) {
    console.error('sync step failed, retrying:', err instanceof Error ? err.message : err);
    await new Promise((res) => setTimeout(res, cfg.pollMs));
  }
}
if (staleFrom !== null) await rebuildHourly(sql, cfg.chainId, new Date(Number(staleFrom) * 1000));
await sql.end();
