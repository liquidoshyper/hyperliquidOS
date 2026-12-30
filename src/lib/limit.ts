import "server-only";
import { NextResponse } from "next/server";

// A per-visitor limit kept in memory: one web instance serves the site. It guards endpoints whose
// every call spends paid RPC requests, so one script cannot use up the quota the whole site reads from.
const WINDOW_MS = 60_000;
const seen = new Map<string, { start: number; n: number }>();

/**
 * True while this visitor is under `perMinute` calls for `bucket`.
 * The visitor is the address in X-Real-IP, which the host writes and a caller cannot set. A request
 * without it never passed the host's edge (the MCP endpoint asking this same server over loopback,
 * which has its own limit), so it is let through.
 */
export function underLimit(req: Request, bucket: string, perMinute: number): boolean {
  const who = req.headers.get("x-real-ip");
  if (!who) return true;
  const key = `${bucket}:${who}`, now = Date.now();
  if (seen.size > 20_000) for (const [k, v] of seen) if (now - v.start > WINDOW_MS) seen.delete(k);
  const e = seen.get(key);
  if (!e || now - e.start > WINDOW_MS) { seen.set(key, { start: now, n: 1 }); return true; }
  return ++e.n <= perMinute;
}

export const tooMany = () =>
  NextResponse.json({ ok: false, error: "Too many requests. Wait a minute." }, { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
