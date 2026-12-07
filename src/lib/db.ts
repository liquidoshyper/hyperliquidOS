import "server-only";
import postgres from "postgres";
import { SCHEMA } from "./schema";

declare global {
  // eslint-disable-next-line no-var
  var __hylqSql: postgres.Sql | undefined;
  // eslint-disable-next-line no-var
  var __hylqSchema: Promise<void> | undefined;
}

function client(): postgres.Sql {
  if (!globalThis.__hylqSql) {
    const url = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalThis.__hylqSql = postgres(url.trim(), { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 });
  }
  return globalThis.__hylqSql;
}

/** Returns a ready client; creates tables on first use in this process. */
export async function db(): Promise<postgres.Sql> {
  const sql = client();
  if (!globalThis.__hylqSchema) {
    globalThis.__hylqSchema = sql.unsafe(SCHEMA).then(() => undefined).catch((e) => {
      globalThis.__hylqSchema = undefined;
      throw e;
    });
  }
  await globalThis.__hylqSchema;
  return sql;
}
