// Analytics of what people do THROUGH HYLQ (not everything on the chain).
// Source: table hylq_activity, filled by /api/terminal/activity after the server verifies each transaction.
import "server-only";
import { db } from "@/lib/db";

export const FRAMES = ["24h", "7d", "30d", "90d", "all"] as const;
export type Frame = (typeof FRAMES)[number];
export const KINDS = ["swap", "liquidity", "vault", "perps"] as const;
export type Kind = (typeof KINDS)[number];

export interface Bucket { t: number; swap: number; liquidity: number; vault: number; perps: number; trades: number; users: number }
export interface Totals { volume: number; fees: number; trades: number; traders: number }
export interface Analytics {
  frame: Frame; sample: boolean; unit: "hour" | "day" | "week"; buckets: Bucket[]; now: Totals; before: Totals | null;
  pairs: { pair: string; volume: number; trades: number }[];
  recent: { at: number; kind: Kind; wallet: string; usd: number; pair: string | null; hash: string | null }[];
  since: number | null;
}

const HOUR = 3_600_000, DAY = 86_400_000;
const SPEC: Record<Frame, { unit: Analytics["unit"]; step: number; count: number }> = {
  "24h": { unit: "hour", step: HOUR, count: 24 }, "7d": { unit: "day", step: DAY, count: 7 }, "30d": { unit: "day", step: DAY, count: 30 },
  "90d": { unit: "week", step: 7 * DAY, count: 13 }, all: { unit: "week", step: 7 * DAY, count: 0 },
};
const empty = (t: number): Bucket => ({ t, swap: 0, liquidity: 0, vault: 0, perps: 0, trades: 0, users: 0 });
const floor = (ms: number, step: number) => Math.floor(ms / step) * step;

export async function getAnalytics(frame: Frame): Promise<Analytics> {
  const spec = SPEC[frame];
  const sql = await db();
  const [first] = await sql<{ t: Date | null }[]>`SELECT min(at) AS t FROM hylq_activity`;
  const end = floor(Date.now(), spec.step) + spec.step;
  const since = first?.t ? first.t.getTime() : null;
  const count = spec.count || Math.max(4, Math.ceil((end - floor(since ?? end - 4 * spec.step, spec.step)) / spec.step));
  const start = end - count * spec.step;
  const rows = await sql<{ kind: Kind; wallet: string; usd: number; fee_usd: number; at: Date; pair: string | null; tx_hash: string }[]>`
    SELECT kind, wallet, usd, fee_usd, at, pair, tx_hash FROM hylq_activity WHERE at >= to_timestamp(${(start - count * spec.step) / 1000}) ORDER BY at DESC LIMIT 50000`;
  const buckets = Array.from({ length: count }, (_, i) => empty(start + i * spec.step));
  const seen = buckets.map(() => new Set<string>());
  const now: Totals = { volume: 0, fees: 0, trades: 0, traders: 0 }, before: Totals = { volume: 0, fees: 0, trades: 0, traders: 0 };
  const w1 = new Set<string>(), w0 = new Set<string>(), pairs = new Map<string, { volume: number; trades: number }>();
  for (const r of rows) {
    const t = r.at.getTime();
    if (t >= start) {
      const i = Math.min(count - 1, Math.floor((t - start) / spec.step)); const b = buckets[i];
      b[r.kind] += r.usd; b.trades += 1; seen[i].add(r.wallet);
      now.volume += r.usd; now.fees += r.fee_usd; now.trades += 1; w1.add(r.wallet);
      if (r.pair) { const p = pairs.get(r.pair) ?? { volume: 0, trades: 0 }; p.volume += r.usd; p.trades += 1; pairs.set(r.pair, p); }
    } else { before.volume += r.usd; before.fees += r.fee_usd; before.trades += 1; w0.add(r.wallet); }
  }
  buckets.forEach((b, i) => { b.users = seen[i].size; }); now.traders = w1.size; before.traders = w0.size;
  return {
    frame, sample: false, unit: spec.unit, buckets, now, before: frame === "all" ? null : before, since,
    pairs: [...pairs].map(([pair, v]) => ({ pair, ...v })).sort((a, b) => b.volume - a.volume).slice(0, 8),
    recent: rows.slice(0, 8).map((r) => ({ at: r.at.getTime(), kind: r.kind, wallet: r.wallet, usd: r.usd, pair: r.pair, hash: r.tx_hash })),
  };
}

/** Made-up figures that only show what the page looks like once there is activity. Always labelled on screen. */
export function sampleAnalytics(frame: Frame): Analytics {
  const spec = SPEC[frame]; const count = spec.count || 26;
  let seed = 20261231 + count * 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const end = floor(Date.now(), spec.step) + spec.step, start = end - count * spec.step;
  const scale = spec.step / DAY;
  const buckets = Array.from({ length: count }, (_, i) => {
    const grow = 0.45 + (0.9 * (i + 1)) / count, wave = 1 + 0.28 * Math.sin(i * 0.9) + (rnd() - 0.5) * 0.5;
    const base = 182_000 * scale * grow * Math.max(0.3, wave);
    const swap = base * (0.42 + rnd() * 0.08), perps = base * (0.3 + rnd() * 0.1), liquidity = base * (0.14 + rnd() * 0.05), vault = base * (0.05 + rnd() * 0.04);
    const trades = Math.round((swap + perps) / 410 + rnd() * 8);
    return { t: start + i * spec.step, swap, liquidity, vault, perps, trades, users: Math.max(3, Math.round(trades * (0.32 + rnd() * 0.1))) };
  });
  const sum = (f: (b: Bucket) => number) => buckets.reduce((s, b) => s + f(b), 0);
  const volume = sum((b) => b.swap + b.liquidity + b.vault + b.perps);
  const now: Totals = { volume, fees: sum((b) => b.swap) * 0.0025, trades: sum((b) => b.trades), traders: Math.round(sum((b) => b.users) * 0.46) };
  const names = ["HYPE / USDC", "KNTQ / HYLQ", "HYPE / KNTQ", "kHYPE / HYPE", "UBTC / USDC", "UETH / HYPE", "HYLQ / HYPE", "USDT0 / USDC"];
  const shares = [0.31, 0.19, 0.14, 0.11, 0.09, 0.07, 0.05, 0.04];
  const swapVol = sum((b) => b.swap);
  const kinds: Kind[] = ["swap", "perps", "swap", "liquidity", "swap", "vault", "perps", "swap"];
  return {
    frame, sample: true, unit: spec.unit, buckets, now, since: start,
    before: frame === "all" ? null : { volume: volume * 0.81, fees: now.fees * 0.78, trades: Math.round(now.trades * 0.86), traders: Math.round(now.traders * 0.9) },
    pairs: names.map((pair, i) => ({ pair, volume: swapVol * shares[i], trades: Math.round((now.trades * shares[i]) / 1.6) })),
    recent: kinds.map((kind, i) => ({ at: Date.now() - (i * 7 + 2) * 60_000, kind, wallet: "0x" + (0x3a91c + i * 0x7f31).toString(16).padStart(8, "0") + "0".repeat(28) + (0x4d2 + i * 97).toString(16).padStart(4, "0"), usd: 120 + rnd() * 6400, pair: kind === "perps" ? "HYPE perp" : names[i % names.length], hash: null })),
  };
}
