import { NextResponse } from "next/server";
import { HEDGE_CURRENCIES, type HedgeCurrency, hedgeQuotes } from "@/lib/terminal/hypercall";

export const dynamic = "force-dynamic";

/** Read-only protective-put quotes from Hypercall for a dollar exposure. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const currency = (q.get("currency") ?? "").toUpperCase() as HedgeCurrency;
  const exposure = Number(q.get("exposure"));
  if (!HEDGE_CURRENCIES.includes(currency)) return NextResponse.json({ ok: false, error: "currency must be HYPE, BTC or ETH" }, { status: 400 });
  if (!Number.isFinite(exposure) || exposure <= 0 || exposure > 1e9) return NextResponse.json({ ok: false, error: "exposure must be a dollar amount above 0" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await hedgeQuotes(currency, exposure)) }, { headers: { "cache-control": "public, max-age=15" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Hypercall did not answer" }, { status: 502 });
  }
}
