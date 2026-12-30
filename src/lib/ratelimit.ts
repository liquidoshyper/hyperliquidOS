import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { db } from "./db";

export async function clientIp(): Promise<string> {
  const h = await headers();
  // Only a header the host itself writes can be believed: a visitor can send any other one and pick its value,
  // which would give them a fresh limit on every request.
  // Railway (production) always sets X-Real-IP, so the Netlify header is read only where Railway's is absent.
  return h.get("x-real-ip") || h.get("x-nf-client-connection-ip") || "unknown";
}

/** Fixed-window limiter stored in Postgres. Returns true when the call is allowed. */
export async function rateLimit(bucket: string, subject: string, limit: number, windowSeconds: number): Promise<boolean> {
  const sql = await db();
  const key = `${bucket}:${createHash("sha256").update(subject).digest("hex").slice(0, 32)}`;
  const [row] = await sql`
    INSERT INTO rate_limits (key, window_start, count) VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSeconds})
                   THEN 1 ELSE rate_limits.count + 1 END,
      window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => ${windowSeconds})
                   THEN now() ELSE rate_limits.window_start END
    RETURNING count`;
  return row.count <= limit;
}
