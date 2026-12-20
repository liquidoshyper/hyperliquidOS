// Rebuild hourly aggregates from raw events. Usage: DATABASE_URL=... npm run rebuild-hourly [-- <ISO start time>]
import postgres from 'postgres';
import { ELYSIUM } from './chain.js';
import { rebuildHourly } from './metrics.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Missing environment variable DATABASE_URL');
const since = new Date(process.argv[2] ?? '2026-11-01T00:00:00Z');
if (Number.isNaN(since.getTime())) throw new Error(`Not a date: ${process.argv[2]}`);
const sql = postgres(url, { onnotice: () => {} });
console.log('hours written:', await rebuildHourly(sql, ELYSIUM.chainId, since));
await sql.end();
