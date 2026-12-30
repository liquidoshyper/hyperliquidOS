import { NextResponse } from "next/server";
import { EX } from "@/lib/terminal/precompiles";
import { orderDryRun } from "@/lib/terminal/precompile-run";
import { tooMany, underLimit } from "@/lib/limit";

export const dynamic = "force-dynamic";

/** Builds an EL1Write limit order from live reads and simulates it on the lane. Nothing is sent. */
export async function GET(req: Request) {
  if (!underLimit(req, "lab-order", 30)) return tooMany();
  const q = new URL(req.url).searchParams;
  const perp = Number(q.get("perp") ?? 3), usd = Number(q.get("usd") ?? 12), away = Number(q.get("away") ?? 10);
  if (!Number.isInteger(perp) || perp < 0 || perp > 100_000) return NextResponse.json({ ok: false, error: "perp must be a market index" }, { status: 400 });
  if (!(usd >= 1 && usd <= 1_000_000)) return NextResponse.json({ ok: false, error: "size must be between 1 and 1,000,000 dollars" }, { status: 400 });
  if (!(away >= 0 && away <= 90)) return NextResponse.json({ ok: false, error: "distance from the mark must be between 0 and 90 percent" }, { status: 400 });
  const out = await orderDryRun({ perp, usd, awayPct: away, buy: q.get("side") !== "sell", emitter: q.get("emitter") ?? EX.emitter, lane: q.get("lane") === "attested" ? "attested" : "canonical" });
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
