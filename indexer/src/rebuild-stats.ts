// Recompute pool_stats and token_stats for every pool from the stored events. Usage: npm run rebuild-stats
import postgres from 'postgres';
import { ELYSIUM } from './chain.js';
import { migrate } from './migrate.js';
import { refreshPoolTvl, refreshTokenStats, refreshVolume24h, touchedPools } from './stats.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Missing environment variable DATABASE_URL');
const sql = postgres(url, { onnotice: () => {} });
await migrate(sql);
const ids = await touchedPools(sql, ELYSIUM.chainId);
let failed = 0;
for (let i = 0; i < ids.length; i += 500) failed += await refreshPoolTvl(sql, ELYSIUM.chainId, ids.slice(i, i + 500));
const vol = await refreshVolume24h(sql, ELYSIUM.chainId);
const tokens = await refreshTokenStats(sql, ELYSIUM.chainId);
console.log(`pools ${ids.length}, not computable ${failed}, with 24 h volume ${vol}, tokens ${tokens}`);
await sql.end();
