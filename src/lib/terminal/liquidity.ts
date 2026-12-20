export interface LiquidityBin {
  /** Price of token0 in token1 at the lower and upper edge of the bin, decimals applied. */
  priceLower: number;
  priceUpper: number;
  /** USD held in the bin at current prices, or raw liquidity units when a price is missing. */
  value: number;
  current: boolean;
}

/**
 * Split the price range around the current tick into bins and work out what each bin holds.
 * Below the current price a range holds token1; above it, token0. Display only: uses floats.
 */
export function liquidityBins(
  ticks: { tick: number; net: string }[],
  currentTick: number,
  opts: { decimals0: number; decimals1: number; price0Usd: number | null; price1Usd: number | null; tickSpacing: number; bins?: number },
): { bins: LiquidityBin[]; inUsd: boolean } {
  if (!ticks.length) return { bins: [], inUsd: false };
  const count = opts.bins ?? 48;
  // Show the ticks that sit within 100x of the current price; full-range positions would flatten the view.
  const MAX = 46_054;
  const near = ticks.filter((t) => Math.abs(t.tick - currentTick) <= MAX);
  const reach = near.reduce((m, t) => Math.max(m, Math.abs(t.tick - currentTick)), 0);
  const half = Math.min(MAX, Math.max(reach * 1.08, opts.tickSpacing * 12));
  const step = Math.max(opts.tickSpacing, Math.ceil((half * 2) / count / opts.tickSpacing) * opts.tickSpacing);
  const start = Math.floor((currentTick - (step * count) / 2) / step) * step;
  const inUsd = opts.price0Usd !== null && opts.price1Usd !== null;
  const scale = 10 ** (opts.decimals0 - opts.decimals1);
  const sqrtAt = (tick: number) => 1.0001 ** (tick / 2);
  let i = 0;
  let liquidity = 0;
  const bins: LiquidityBin[] = [];
  for (let b = 0; b < count; b++) {
    const lo = start + b * step;
    const hi = lo + step;
    // Liquidity can change inside a bin; walk the initialised ticks and add up piece by piece.
    while (i < ticks.length && ticks[i].tick <= lo) liquidity += Number(ticks[i++].net);
    let value = 0;
    let from = lo;
    let j = i;
    let l = liquidity;
    const piece = (a: number, z: number, liq: number) => {
      if (liq <= 0 || z <= a) return;
      if (!inUsd) { value = Math.max(value, liq); return; }
      const below = Math.min(z, Math.max(a, currentTick));
      if (below > a) value += (liq * (sqrtAt(below) - sqrtAt(a)) / 10 ** opts.decimals1) * opts.price1Usd!;
      if (z > below) value += (liq * (1 / sqrtAt(below) - 1 / sqrtAt(z)) / 10 ** opts.decimals0) * opts.price0Usd!;
    };
    while (j < ticks.length && ticks[j].tick < hi) {
      piece(from, ticks[j].tick, l);
      from = ticks[j].tick;
      l += Number(ticks[j].net);
      j++;
    }
    piece(from, hi, l);
    bins.push({ priceLower: 1.0001 ** lo * scale, priceUpper: 1.0001 ** hi * scale, value, current: currentTick >= lo && currentTick < hi });
  }
  return { bins, inUsd };
}
