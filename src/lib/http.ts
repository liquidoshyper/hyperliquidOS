import "server-only";
import { NextResponse } from "next/server";

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function claimResponse(r: { status: string; spot?: number }) {
  if (r.status === "full") return json({ ok: false, error: "The whitelist is full." }, 409);
  return json({ ok: true, status: r.status, spot: r.spot });
}

/** Rejects cross-site POSTs (browsers always send Origin on POST). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).host === new URL(req.url).host || new URL(origin).host === req.headers.get("host"); }
  catch { return false; }
}
