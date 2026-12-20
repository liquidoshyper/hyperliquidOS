import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postgres, { type Sql } from 'postgres';

const dir = fileURLToPath(new URL('../sql/', import.meta.url));

/** Run every file in sql/ in name order. Each file is idempotent. */
export async function migrate(sql: Sql): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) await sql.unsafe(await readFile(dir + f, 'utf8'));
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Missing environment variable DATABASE_URL');
  const sql = postgres(url, { onnotice: () => {} });
  console.log('applied', (await migrate(sql)).join(', '));
  await sql.end();
}
