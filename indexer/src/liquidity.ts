import { getAmount0, getAmount1, getSqrtPriceAtTick, isqrt } from './math/tick.js';

/** Net liquidity change when the price crosses a tick upward. */
export interface TickNet {
  tick: number;
  liquidityNet: bigint;
}

export interface LiquidityChange {
  tickLower: number;
  tickUpper: number;
  liquidityDelta: bigint;
}

/** Fold ModifyLiquidity events into a sorted tick map. Ticks whose net is zero are dropped. */
export function buildTickMap(changes: Iterable<LiquidityChange>): TickNet[] {
  const net = new Map<number, bigint>();
  for (const c of changes) {
    net.set(c.tickLower, (net.get(c.tickLower) ?? 0n) + c.liquidityDelta);
    net.set(c.tickUpper, (net.get(c.tickUpper) ?? 0n) - c.liquidityDelta);
  }
  return [...net.entries()]
    .filter(([, v]) => v !== 0n)
    .sort((a, b) => a[0] - b[0])
    .map(([tick, liquidityNet]) => ({ tick, liquidityNet }));
}

interface Segment {
  sqrtLower: bigint;
  sqrtUpper: bigint;
  liquidity: bigint;
}

function segments(ticks: TickNet[]): Segment[] {
  const out: Segment[] = [];
  let liquidity = 0n;
  for (let i = 0; i < ticks.length - 1; i++) {
    liquidity += ticks[i].liquidityNet;
    if (liquidity < 0n) throw new Error(`negative liquidity above tick ${ticks[i].tick}: the event history is incomplete`);
    if (liquidity > 0n) {
      out.push({
        sqrtLower: getSqrtPriceAtTick(ticks[i].tick),
        sqrtUpper: getSqrtPriceAtTick(ticks[i + 1].tick),
        liquidity,
      });
    }
  }
  return out;
}

/** Liquidity in range at `sqrtPriceX96`. Should equal StateView.getLiquidity for a fully indexed pool. */
export function activeLiquidity(ticks: TickNet[], sqrtPriceX96: bigint): bigint {
  for (const s of segments(ticks)) if (sqrtPriceX96 >= s.sqrtLower && sqrtPriceX96 < s.sqrtUpper) return s.liquidity;
  return 0n;
}

/**
 * Token amounts backing all open liquidity at the given price: the pool's TVL in raw token units.
 * Uncollected fees are not included.
 */
export function poolAmounts(ticks: TickNet[], sqrtPriceX96: bigint): { amount0: bigint; amount1: bigint } {
  let amount0 = 0n;
  let amount1 = 0n;
  for (const s of segments(ticks)) {
    if (sqrtPriceX96 <= s.sqrtLower) amount0 += getAmount0(s.sqrtLower, s.sqrtUpper, s.liquidity);
    else if (sqrtPriceX96 >= s.sqrtUpper) amount1 += getAmount1(s.sqrtLower, s.sqrtUpper, s.liquidity);
    else {
      amount0 += getAmount0(sqrtPriceX96, s.sqrtUpper, s.liquidity);
      amount1 += getAmount1(s.sqrtLower, sqrtPriceX96, s.liquidity);
    }
  }
  return { amount0, amount1 };
}

/**
 * Depth: how much can be sold into the pool before the price moves by `bps` basis points, fees excluded.
 * `token1In` moves the price of token0 up; `token0In` moves it down.
 */
export function depth(ticks: TickNet[], sqrtPriceX96: bigint, bps: number): { token0In: bigint; token1In: bigint } {
  const scale = 10n ** 18n;
  const up = (sqrtPriceX96 * isqrt(((10_000n + BigInt(bps)) * scale * scale) / 10_000n)) / scale;
  const down = (sqrtPriceX96 * isqrt(((10_000n - BigInt(bps)) * scale * scale) / 10_000n)) / scale;
  let token0In = 0n;
  let token1In = 0n;
  const max = (a: bigint, b: bigint) => (a > b ? a : b);
  const min = (a: bigint, b: bigint) => (a < b ? a : b);
  for (const s of segments(ticks)) {
    const upLo = max(s.sqrtLower, sqrtPriceX96);
    const upHi = min(s.sqrtUpper, up);
    if (upHi > upLo) token1In += getAmount1(upLo, upHi, s.liquidity);
    const dnLo = max(s.sqrtLower, down);
    const dnHi = min(s.sqrtUpper, sqrtPriceX96);
    if (dnHi > dnLo) token0In += getAmount0(dnLo, dnHi, s.liquidity);
  }
  return { token0In, token1In };
}
