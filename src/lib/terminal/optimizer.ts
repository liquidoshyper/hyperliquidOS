import type { PoolDetail } from "./data";

/**
 * HYLQ Optimizer, first version: compares price ranges for one pool using only what already happened
 * on chain. Every figure is a description of the past week or day under stated assumptions, never a forecast.
 */
export interface RangeRow {
  label: string;
  /** Half-width of the range as a fraction of the current price; null for full range. */
  width: number | null;
  /** Share of the past week's hourly closes that fell inside the range centred on the current price. */
  inRange: number | null;
  /** Liquidity one dollar provides in this range, relative to the same dollar spread over the full range. */
  efficiency: number;
  /** Fees a $1,000 position would have collected over the last 24 hours, had it sat in this range. */
  feesPer1000: number | null;
  /** That position's share of the pool's active liquidity, with itself included. */
  share: number | null;
}

export interface RangeAnalysis {
  rows: RangeRow[];
  /** Hourly closes used (hours with at least one swap in the last 7 days). */
  hoursUsed: number;
  /** Why fee figures are missing, when they are. */
  feeNote: string | null;
}

export const WIDTHS = [0.05, 0.1, 0.2, 0.5];
const LN_TICK = Math.log(1.0001);

export function analyseRanges(p: PoolDetail, now = Date.now()): RangeAnalysis {
  const week = p.hours.filter((h) => now - new Date(h.hour).getTime() <= 7 * 86_400_000);
  const enough = week.length >= 12 && p.tick !== null;
  const within = (w: number) => {
    if (!enough || p.tick === null) return null;
    const lo = p.tick + Math.log(1 - w) / LN_TICK, hi = p.tick + Math.log(1 + w) / LN_TICK;
    return week.filter((h) => h.closeTick >= lo && h.closeTick <= hi).length / week.length;
  };

  // Value in USD of the pool's active liquidity if it were spread over the full range: L * (p0/sqrtP + p1*sqrtP),
  // with prices per raw unit. A missing token price is derived from the other through the pool price.
  let fullValue: number | null = null, feeNote: string | null = null;
  const sqrtP = p.sqrtPriceX96 ? Number(BigInt(p.sqrtPriceX96)) / 2 ** 96 : null;
  const L = p.liquidity ? Number(BigInt(p.liquidity)) : null;
  if (sqrtP && L && p.token0.decimals !== null && p.token1.decimals !== null) {
    let r0 = p.price0Usd !== null ? p.price0Usd / 10 ** p.token0.decimals : null;
    let r1 = p.price1Usd !== null ? p.price1Usd / 10 ** p.token1.decimals : null;
    if (r0 === null && r1 !== null) r0 = r1 * sqrtP * sqrtP;
    if (r1 === null && r0 !== null) r1 = r0 / (sqrtP * sqrtP);
    if (r0 !== null && r1 !== null) fullValue = L * (r0 / sqrtP + r1 * sqrtP);
  }
  if (fullValue === null || !(fullValue > 0)) feeNote = "Fee figures need a USD price for this pool's tokens and its active liquidity, which are not available.";
  else if (!(p.feesUsd24h > 0)) feeNote = p.hooks !== "0x0000000000000000000000000000000000000000"
    ? "This pool's swap events report no LP fee (its fee is set by a hook), so fee figures cannot be worked out."
    : "This pool recorded no LP fees in the last 24 hours.";

  const row = (label: string, width: number | null): RangeRow => {
    const efficiency = width === null ? 1 : 2 / (2 - Math.sqrt(1 - width) - 1 / Math.sqrt(1 + width));
    const inRange = width === null ? (enough ? 1 : null) : within(width);
    let share: number | null = null, feesPer1000: number | null = null;
    if (feeNote === null && fullValue !== null) {
      const mine = (1000 * efficiency) / fullValue; // the position's liquidity as a fraction of the pool's active liquidity
      share = mine / (1 + mine);
      if (inRange !== null) feesPer1000 = p.feesUsd24h * share * inRange;
    }
    return { label, width, inRange, efficiency, feesPer1000, share };
  };
  return { rows: [...WIDTHS.map((w) => row(`±${w * 100}%`, w)), row("Full range", null)], hoursUsed: week.length, feeNote };
}
