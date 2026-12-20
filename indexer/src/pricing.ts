// USD prices derived from pool state only. No oracle is confirmed live on Elysium, so:
//   1. USDC is taken as exactly 1 USD.
//   2. HYPE (native and WHYPE) is priced from the deepest hook-free HYPE/USDC pool.
//   3. Every other token is priced from its deepest pool against USDC or HYPE.
// A pool only counts if the reference side of its in-range liquidity is worth at least `minDepthUsd`;
// tokens without such a pool get no price rather than a guessed one.

import { Q96 } from './math/tick.js';
import type { Hex } from './types.js';

export const X36 = 10n ** 36n;
const Q192 = Q96 * Q96;

export interface PricedPool {
  poolId: Hex;
  currency0: Hex;
  currency1: Hex;
  hooks: Hex;
  sqrtPriceX96: bigint;
  /** In-range liquidity. */
  liquidity: bigint;
}

export interface PricingConfig {
  usdc: Hex;
  usdcDecimals: number;
  /** Addresses that all mean HYPE: the zero address (native) and WHYPE. */
  hype: Hex[];
  /** Minimum USD value of the reference side of a pool's in-range liquidity. */
  minDepthUsd: bigint;
}

export interface TokenPrice {
  /** USD per smallest unit of the token, times 10^36. */
  usdX36PerRaw: bigint;
  sourcePool: Hex | null;
}

const ZERO = '0x0000000000000000000000000000000000000000';
const lc = (a: string) => a.toLowerCase() as Hex;

/** Virtual reserves of the in-range liquidity at the current price: x = L / sqrtP, y = L * sqrtP. */
export function virtualReserves(p: PricedPool): { reserve0: bigint; reserve1: bigint } {
  if (p.sqrtPriceX96 <= 0n) return { reserve0: 0n, reserve1: 0n };
  return { reserve0: (p.liquidity * Q96) / p.sqrtPriceX96, reserve1: (p.liquidity * p.sqrtPriceX96) / Q96 };
}

/** Price of `token` in a pool given the price of the pool's other currency. */
function priceThrough(p: PricedPool, token: Hex, otherUsdX36: bigint): bigint {
  const sq = p.sqrtPriceX96 * p.sqrtPriceX96; // raw token1 per raw token0, times 2^192
  return lc(p.currency0) === token ? (otherUsdX36 * sq) / Q192 : (otherUsdX36 * Q192) / sq;
}

export function computePrices(pools: PricedPool[], cfg: PricingConfig): Map<Hex, TokenPrice> {
  const usdc = lc(cfg.usdc);
  const hype = new Set(cfg.hype.map(lc));
  const prices = new Map<Hex, TokenPrice>();
  const usdcX36 = X36 / 10n ** BigInt(cfg.usdcDecimals);
  prices.set(usdc, { usdX36PerRaw: usdcX36, sourcePool: null });
  const minDepthX36 = cfg.minDepthUsd * X36;

  /** USD value (x10^36) of the reference side of a pool's in-range liquidity. */
  const refDepth = (p: PricedPool, ref: Hex, refUsdX36: bigint) => {
    const r = virtualReserves(p);
    return (lc(p.currency0) === ref ? r.reserve0 : r.reserve1) * refUsdX36;
  };

  // HYPE from the deepest hook-free HYPE/USDC pool.
  let best: { depth: bigint; price: bigint; pool: Hex } | null = null;
  for (const p of pools) {
    if (p.sqrtPriceX96 <= 0n || lc(p.hooks) !== ZERO) continue;
    const c0 = lc(p.currency0);
    const c1 = lc(p.currency1);
    const hypeSide = hype.has(c0) && c1 === usdc ? c0 : hype.has(c1) && c0 === usdc ? c1 : null;
    if (!hypeSide) continue;
    const depth = refDepth(p, usdc, usdcX36);
    if (depth < minDepthX36) continue;
    if (!best || depth > best.depth) best = { depth, price: priceThrough(p, hypeSide, usdcX36), pool: p.poolId };
  }
  if (best && best.price > 0n) for (const h of hype) prices.set(h, { usdX36PerRaw: best.price, sourcePool: best.pool });

  // Everything else: one hop to USDC or HYPE, through the pool with the deepest reference side.
  const refs = new Map([...prices.entries()].map(([k, v]) => [k, v.usdX36PerRaw]));
  const candidates = new Map<Hex, { depth: bigint; price: bigint; pool: Hex }>();
  for (const p of pools) {
    if (p.sqrtPriceX96 <= 0n) continue;
    const c0 = lc(p.currency0);
    const c1 = lc(p.currency1);
    for (const [token, ref] of [[c0, c1], [c1, c0]] as const) {
      const refUsd = refs.get(ref);
      if (refUsd === undefined || refs.has(token)) continue;
      const depth = refDepth(p, ref, refUsd);
      if (depth < minDepthX36) continue;
      const price = priceThrough(p, token, refUsd);
      const cur = candidates.get(token);
      if (price > 0n && (!cur || depth > cur.depth)) candidates.set(token, { depth, price, pool: p.poolId });
    }
  }
  for (const [token, c] of candidates) prices.set(token, { usdX36PerRaw: c.price, sourcePool: c.pool });
  return prices;
}

/** USD value of a raw token amount, in micro-dollars (10^-6 USD), rounded down. */
export function usdMicros(amountRaw: bigint, usdX36PerRaw: bigint): bigint {
  return (amountRaw * usdX36PerRaw) / 10n ** 30n;
}

/** Price of one whole token as a decimal string, for display. */
export function formatUsdPerToken(usdX36PerRaw: bigint, decimals: number, digits = 12): string {
  const scaled = (usdX36PerRaw * 10n ** BigInt(decimals) * 10n ** BigInt(digits)) / X36;
  const s = scaled.toString().padStart(digits + 1, '0');
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/\.?0+$/, '') || '0';
}
