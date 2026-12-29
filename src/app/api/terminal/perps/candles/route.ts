import { NextResponse } from "next/server";
import { PERP_INTERVALS, perpCandles, type PerpInterval } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";

// Candles of one Hyperliquid TESTNET perp market, for the Perps preview chart.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const coin = q.get("coin") ?? "", interval = (q.get("interval") ?? "15m") as PerpInterval;
  if (!/^[A-Za-z0-9:@._-]{1,24}$/.test(coin) || !(interval in PERP_INTERVALS)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const candles = await perpCandles(coin, interval);
  if (!candles) return NextResponse.json({ error: "upstream" }, { status: 502 });
  return NextResponse.json({ coin, interval, network: "hyperliquid-testnet", candles }, { headers: { "cache-control": "public, max-age=5" } });
}
