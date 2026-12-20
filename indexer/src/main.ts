import postgres from 'postgres';
import { ELYSIUM } from './chain.js';
import { loadConfig } from './config.js';
import { migrate } from './migrate.js';
import { PgStore } from './pg-store.js';
import { makeClient, rpcReader } from './rpc.js';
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
while (!stopping) {
  try {
    const r = await syncStep(chain, store, cfg);
    if (r.status === 'rolled_back') console.warn('reorg: rolled back to', r.checkpoint?.blockNumber ?? 'start');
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
await sql.end();
