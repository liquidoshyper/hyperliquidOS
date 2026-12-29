import "server-only";

// Read-only option quotes from Hypercall (options exchange on HyperEVM). Nothing here signs or sends an order.
const API = "https://api.hypercall.xyz";

/** Underlyings a quote can be asked for. HYPE is asked for too: it answers with quotes the day Hypercall lists it. */
export const HEDGE_CURRENCIES = ["HYPE", "BTC", "ETH"] as const;
export type HedgeCurrency = (typeof HEDGE_CURRENCIES)[number];

export interface HedgeQuote {
  instrument: string;
  expiry: number; // unix ms
  days: number;
  strike: number;
  strikePct: number; // strike as a share of spot
  askUsd: number; // per 1 unit of the underlying
  bidUsd: number | null;
  size: number; // units of the underlying that match the exposure
  premiumUsd: number;
  premiumPct: number; // of the exposure
  delta: number | null;
  iv: number | null;
}
export interface HedgeAnswer { currency: HedgeCurrency; listed: boolean; spot: number | null; exposureUsd: number; quotes: HedgeQuote[]; at: number }

type Row = { instrument_name: string; expiration_timestamp: number; indicative_ask_price?: number; indicative_bid_price?: number; ask_price?: number; bid_price?: number; underlying_price?: number; ask_iv?: number; mark_iv?: number; greeks?: { delta?: number } };
const memo = new Map<string, { at: number; rows: Row[] }>();

async function summary(currency: HedgeCurrency): Promise<Row[]> {
  const hit = memo.get(currency);
  if (hit && Date.now() - hit.at < 30_000) return hit.rows;
  const res = await fetch(`${API}/options-summary?currency=${currency}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Hypercall answered ${res.status}`);
  const body = (await res.json()) as { result?: Row[] };
  const rows = Array.isArray(body.result) ? body.result : [];
  memo.set(currency, { at: Date.now(), rows });
  return rows;
}

const DAY = 86_400_000;
const TARGET_DAYS = [7, 14, 30];
const TARGET_STRIKES = [1, 0.9, 0.8];

/** Protective puts for a dollar exposure: three expiries by three strikes, priced at the ask. */
export async function hedgeQuotes(currency: HedgeCurrency, exposureUsd: number): Promise<HedgeAnswer> {
  const rows = await summary(currency);
  const now = Date.now();
  const puts = rows
    .map((r) => {
      const strike = Number(r.instrument_name.split("-")[2]);
      const ask = (r.ask_price ?? 0) > 0 ? r.ask_price! : (r.indicative_ask_price ?? 0);
      const bid = (r.bid_price ?? 0) > 0 ? r.bid_price! : (r.indicative_bid_price ?? 0);
      return { r, strike, ask, bid };
    })
    .filter((x) => x.r.instrument_name.endsWith("-P") && x.ask > 0 && Number.isFinite(x.strike) && x.r.expiration_timestamp - now > 2 * DAY);
  const spot = rows.find((r) => (r.underlying_price ?? 0) > 0)?.underlying_price ?? null;
  if (!spot || puts.length === 0) return { currency, listed: rows.length > 0, spot, exposureUsd, quotes: [], at: now };

  const expiries = [...new Set(puts.map((x) => x.r.expiration_timestamp))].sort((a, b) => a - b);
  const pickExp = [...new Set(TARGET_DAYS.map((d) => expiries.reduce((best, e) => (Math.abs(e - now - d * DAY) < Math.abs(best - now - d * DAY) ? e : best), expiries[0])))];
  const size = exposureUsd / spot;
  const quotes: HedgeQuote[] = [];
  for (const exp of pickExp) {
    const at = puts.filter((x) => x.r.expiration_timestamp === exp);
    const seen = new Set<number>();
    for (const t of TARGET_STRIKES) {
      const x = at.reduce((best, c) => (Math.abs(c.strike - spot * t) < Math.abs(best.strike - spot * t) ? c : best), at[0]);
      if (seen.has(x.strike) || Math.abs(x.strike / spot - t) > 0.06) continue;
      seen.add(x.strike);
      quotes.push({
        instrument: x.r.instrument_name, expiry: exp, days: Math.round((exp - now) / DAY), strike: x.strike, strikePct: x.strike / spot,
        askUsd: x.ask, bidUsd: x.bid > 0 ? x.bid : null, size, premiumUsd: x.ask * size, premiumPct: (x.ask * size) / exposureUsd,
        delta: x.r.greeks?.delta ?? null, iv: x.r.ask_iv ?? x.r.mark_iv ?? null,
      });
    }
  }
  return { currency, listed: true, spot, exposureUsd, quotes, at: now };
}
