import "server-only";
import { db } from "@/lib/db";
import { CHAIN_ID, type TokenRef } from "./data";
import { REFERENCE_TOKENS } from "./format";

/**
 * HYLQ Intelligence, first version: rule-based signals computed from the indexed chain data.
 * Every signal carries the numbers it was derived from. Nothing here predicts prices or returns.
 */
export type SignalKind = "volume_spike" | "volume_drop" | "price_up" | "price_down" | "new_active" | "fee_rate";

export interface Signal {
  kind: SignalKind;
  poolId: string;
  protocol: "v3" | "v4";
  token0: TokenRef;
  token1: TokenRef;
  fee: number;
  /** One sentence stating what was observed. */
  headline: string;
  /** The inputs behind the headline, as label and value. */
  factors: { label: string; value: string }[];
  /** Ranking strength within its kind; larger is stronger. */
  score: number;
  tvlRefUsd: number;
}

export interface Briefing {
  asOf: string | null;
  swaps24h: number;
  swapsPrev24h: number;
  newPools24h: number;
  newPoolsPrev24h: number;
  activePools24h: number;
  watched: number;
  signals: Signal[];
}

/** Pools are watched once their reference-side liquidity reaches this many US dollars. */
export const WATCH_MIN_TVL = 1_000;
export const RULES = {
  spike: 3, // 24h volume at least 3x the pool's own daily average of the 7 days before
  drop: 0.2, // 24h volume at most a fifth of that average
  priceMove: 0.15, // price changed by at least 15% in 24h
  minSwaps: 20,
  newHours: 72,
  newSwaps: 50,
};

let memo: { at: number; value: Promise<Briefing> } | null = null;

const usd = (v: number) => "$" + (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const pct = (v: number) => (v >= 0 ? "+" : "") + (v * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";
const times = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 }) + "x";

export function getBriefing(): Promise<Briefing> {
  if (memo && Date.now() - memo.at < 30_000) return memo.value;
  const value = load().catch((e) => { memo = null; throw e; });
  memo = { at: Date.now(), value };
  return value;
}

async function load(): Promise<Briefing> {
  const sql = await db();
  const [totals, rows] = await Promise.all([
    sql`
      SELECT
        (SELECT COALESCE(sum(swaps), 0)::float8 FROM pool_hourly WHERE chain_id = ${CHAIN_ID} AND hour >= now() - interval '24 hours') AS s24,
        (SELECT COALESCE(sum(swaps), 0)::float8 FROM pool_hourly WHERE chain_id = ${CHAIN_ID} AND hour >= now() - interval '48 hours' AND hour < now() - interval '24 hours') AS s48,
        (SELECT count(DISTINCT pool_id)::int FROM pool_hourly WHERE chain_id = ${CHAIN_ID} AND hour >= now() - interval '24 hours') AS active,
        (SELECT count(*)::int FROM pools WHERE chain_id = ${CHAIN_ID} AND created_at >= now() - interval '24 hours') AS n24,
        (SELECT count(*)::int FROM pools WHERE chain_id = ${CHAIN_ID} AND created_at >= now() - interval '48 hours' AND created_at < now() - interval '24 hours') AS n48,
        (SELECT updated_at FROM indexer_checkpoints WHERE chain_id = ${CHAIN_ID} LIMIT 1) AS as_of`,
    sql`
      WITH big AS (
        SELECT pool_id FROM pool_stats WHERE chain_id = ${CHAIN_ID} AND tvl_ref_usd >= ${WATCH_MIN_TVL}
        ORDER BY tvl_ref_usd DESC LIMIT 600
      ), h AS (
        SELECT ph.pool_id,
          COALESCE(sum(ph.swaps) FILTER (WHERE ph.hour >= now() - interval '24 hours'), 0)::int AS sw24,
          COALESCE(sum(ph.swaps) FILTER (WHERE ph.hour < now() - interval '24 hours'), 0)::int AS sw7,
          COALESCE(sum(ph.volume0) FILTER (WHERE ph.hour >= now() - interval '24 hours'), 0)::float8 AS v24,
          COALESCE(sum(ph.volume0) FILTER (WHERE ph.hour < now() - interval '24 hours'), 0)::float8 AS v7,
          (array_agg(ph.close_tick ORDER BY ph.hour DESC))[1] AS tick_now,
          (array_agg(ph.close_tick ORDER BY ph.hour DESC) FILTER (WHERE ph.hour < now() - interval '24 hours'))[1] AS tick_then
        FROM pool_hourly ph JOIN big b ON b.pool_id = ph.pool_id
        WHERE ph.chain_id = ${CHAIN_ID} AND ph.hour >= now() - interval '8 days'
        GROUP BY ph.pool_id
      )
      SELECT p.pool_id, p.currency0, p.currency1, p.fee, p.protocol, p.created_at,
        t0.symbol AS s0, t0.name AS n0, t0.decimals AS d0, t1.symbol AS s1, t1.name AS n1, t1.decimals AS d1,
        s.tvl_ref_usd::float8 AS tvl_ref, s.tvl_usd::float8 AS tvl, s.volume_usd_24h::float8 AS vol, s.fees_usd_24h::float8 AS fees, s.swaps_24h AS swaps,
        h.sw24, h.sw7, h.v24, h.v7, h.tick_now, h.tick_then
      FROM big b
      JOIN pools p ON p.chain_id = ${CHAIN_ID} AND p.pool_id = b.pool_id
      JOIN pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
      LEFT JOIN h ON h.pool_id = p.pool_id
      LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
      LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1`,
  ]);

  const signals: Signal[] = [];
  const now = Date.now();
  for (const r of rows) {
    const token0: TokenRef = { address: r.currency0, symbol: r.s0, name: r.n0, decimals: r.d0 };
    const token1: TokenRef = { address: r.currency1, symbol: r.s1, name: r.n1, decimals: r.d1 };
    const base = { poolId: r.pool_id as string, protocol: (r.protocol === "v3" ? "v3" : "v4") as "v3" | "v4", token0, token1, fee: r.fee as number, tvlRefUsd: (r.tvl_ref as number) ?? 0 };
    const tvlLine = { label: "Liquidity (reference side)", value: usd(base.tvlRefUsd) };
    const ageHours = (now - new Date(r.created_at as Date).getTime()) / 3_600_000;
    const sw24 = (r.sw24 as number | null) ?? 0, sw7 = (r.sw7 as number | null) ?? 0;
    const v24 = (r.v24 as number | null) ?? 0, v7 = (r.v7 as number | null) ?? 0;
    const daily = v7 / 7;

    if (ageHours < RULES.newHours && sw24 >= RULES.newSwaps) {
      signals.push({ ...base, kind: "new_active", score: sw24, headline: `Created ${Math.max(1, Math.round(ageHours))} hours ago and already traded ${sw24.toLocaleString("en-US")} times in 24 hours.`,
        factors: [{ label: "Swaps 24h", value: sw24.toLocaleString("en-US") }, { label: "Volume 24h", value: usd((r.vol as number) ?? 0) }, tvlLine] });
    } else if (ageHours >= RULES.newHours && daily > 0) {
      const ratio = v24 / daily;
      if (ratio >= RULES.spike && sw24 >= RULES.minSwaps) {
        signals.push({ ...base, kind: "volume_spike", score: ratio, headline: `Traded ${times(ratio)} its usual daily volume in the last 24 hours.`,
          factors: [{ label: "Volume 24h", value: usd((r.vol as number) ?? 0) }, { label: "Swaps 24h vs daily average before", value: `${sw24.toLocaleString("en-US")} vs ${Math.round(sw7 / 7).toLocaleString("en-US")}` }, tvlLine] });
      } else if (ratio <= RULES.drop && sw7 / 7 >= RULES.minSwaps) {
        signals.push({ ...base, kind: "volume_drop", score: 1 / Math.max(ratio, 0.001), headline: `Trading fell to ${(ratio * 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}% of its usual daily volume.`,
          factors: [{ label: "Swaps 24h vs daily average before", value: `${sw24.toLocaleString("en-US")} vs ${Math.round(sw7 / 7).toLocaleString("en-US")}` }, tvlLine] });
      }
    }

    if (r.tick_now !== null && r.tick_then !== null && sw24 >= RULES.minSwaps) {
      // A tick is a 0.01% step in the price of token 0 quoted in token 1; flip it when token 0 is the reference token.
      const baseIsToken1 = REFERENCE_TOKENS.has(token0.address) && !REFERENCE_TOKENS.has(token1.address);
      const move = Math.pow(1.0001, ((r.tick_now as number) - (r.tick_then as number)) * (baseIsToken1 ? -1 : 1)) - 1;
      if (Math.abs(move) >= RULES.priceMove) {
        const b = baseIsToken1 ? token1 : token0, q = baseIsToken1 ? token0 : token1;
        signals.push({ ...base, kind: move > 0 ? "price_up" : "price_down", score: Math.abs(move), headline: `${b.symbol || "Token"} moved ${pct(move)} against ${q.symbol || "its pair"} in 24 hours in this pool.`,
          factors: [{ label: "Price change 24h", value: pct(move) }, { label: "Swaps 24h", value: sw24.toLocaleString("en-US") }, tvlLine] });
      }
    }

    const tvl = r.tvl as number | null, fees = (r.fees as number | null) ?? 0;
    if (tvl !== null && tvl >= WATCH_MIN_TVL * 2 && fees > 0) {
      const per1000 = (fees / tvl) * 1000;
      if (per1000 >= 1) {
        signals.push({ ...base, kind: "fee_rate", score: per1000, headline: `LPs earned about ${usd(per1000)} in fees per $1,000 of liquidity over the last 24 hours.`,
          factors: [{ label: "Fees 24h", value: usd(fees) }, { label: "Total liquidity", value: usd(tvl) }, { label: "Volume 24h", value: usd((r.vol as number) ?? 0) }] });
      }
    }
  }
  signals.sort((a, b) => b.score - a.score);
  const t = totals[0];
  return {
    asOf: t.as_of ? new Date(t.as_of as Date).toISOString() : null,
    swaps24h: t.s24 as number, swapsPrev24h: t.s48 as number,
    newPools24h: t.n24 as number, newPoolsPrev24h: t.n48 as number,
    activePools24h: t.active as number, watched: rows.length, signals,
  };
}
