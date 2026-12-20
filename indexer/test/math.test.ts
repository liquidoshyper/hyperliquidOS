import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeLiquidity, buildTickMap, depth, poolAmounts } from '../src/liquidity.js';
import { getAmount0, getAmount1, getSqrtPriceAtTick, isqrt, MAX_TICK, MIN_TICK, Q96 } from '../src/math/tick.js';

test('getSqrtPriceAtTick matches Uniswap TickMath constants', () => {
  assert.equal(getSqrtPriceAtTick(0), Q96);
  assert.equal(getSqrtPriceAtTick(MIN_TICK), 4295128739n);
  assert.equal(getSqrtPriceAtTick(MAX_TICK), 1461446703485210103287273052203988822378723970342n);
  assert.throws(() => getSqrtPriceAtTick(MAX_TICK + 1));
});

test('getSqrtPriceAtTick is strictly increasing and close to 1.0001^(tick/2)', () => {
  let prev = getSqrtPriceAtTick(-5000);
  for (let t = -4999; t <= 5000; t++) {
    const cur = getSqrtPriceAtTick(t);
    assert.ok(cur > prev);
    prev = cur;
  }
  for (const t of [-250000, -1234, 1, 4055, 169800, 700001]) {
    const approx = Math.pow(1.0001, t / 2);
    const got = Number(getSqrtPriceAtTick(t)) / Number(Q96);
    assert.ok(Math.abs(got / approx - 1) < 1e-9, `tick ${t}`);
  }
});

test('isqrt rounds down', () => {
  assert.equal(isqrt(0n), 0n);
  assert.equal(isqrt(15n), 3n);
  assert.equal(isqrt(16n), 4n);
  assert.equal(isqrt(10n ** 36n), 10n ** 18n);
  assert.equal(isqrt(10n ** 36n - 1n), 10n ** 18n - 1n);
});

test('a single position holds only token0 above range, only token1 below, both inside', () => {
  const L = 10n ** 24n;
  const ticks = buildTickMap([{ tickLower: -600, tickUpper: 600, liquidityDelta: L }]);
  const lo = getSqrtPriceAtTick(-600);
  const hi = getSqrtPriceAtTick(600);

  const below = poolAmounts(ticks, getSqrtPriceAtTick(-1000));
  assert.equal(below.amount1, 0n);
  assert.equal(below.amount0, getAmount0(lo, hi, L));

  const above = poolAmounts(ticks, getSqrtPriceAtTick(1000));
  assert.equal(above.amount0, 0n);
  assert.equal(above.amount1, getAmount1(lo, hi, L));

  const mid = poolAmounts(ticks, Q96);
  assert.ok(mid.amount0 > 0n && mid.amount1 > 0n);
  // Symmetric range around price 1: both sides hold almost the same amount.
  const diff = mid.amount0 > mid.amount1 ? mid.amount0 - mid.amount1 : mid.amount1 - mid.amount0;
  assert.ok(diff <= 1n);
  assert.equal(activeLiquidity(ticks, Q96), L);
  assert.equal(activeLiquidity(ticks, getSqrtPriceAtTick(1000)), 0n);
});

test('overlapping positions add up and removals net out', () => {
  const ticks = buildTickMap([
    { tickLower: -200, tickUpper: 200, liquidityDelta: 500n },
    { tickLower: 0, tickUpper: 400, liquidityDelta: 300n },
    { tickLower: -200, tickUpper: 200, liquidityDelta: -500n },
    { tickLower: -400, tickUpper: 0, liquidityDelta: 70n },
  ]);
  // The fully removed position leaves no ticks behind; tick 0 is shared by two positions.
  assert.deepEqual(ticks, [
    { tick: -400, liquidityNet: 70n },
    { tick: 0, liquidityNet: 230n },
    { tick: 400, liquidityNet: -300n },
  ]);
  assert.equal(activeLiquidity(ticks, getSqrtPriceAtTick(-1)), 70n);
  assert.equal(activeLiquidity(ticks, getSqrtPriceAtTick(1)), 300n);
});

test('depth grows with the size of the move and is bounded by the range', () => {
  const L = 10n ** 24n;
  const ticks = buildTickMap([{ tickLower: -100, tickUpper: 100, liquidityDelta: L }]);
  const d2 = depth(ticks, Q96, 200);
  const d1 = depth(ticks, Q96, 100);
  assert.ok(d1.token1In > 0n && d1.token0In > 0n);
  // A 2% move leaves the +-1% range, so it cannot absorb more than the whole range does.
  assert.equal(d2.token1In, getAmount1(Q96, getSqrtPriceAtTick(100), L));
  assert.ok(d2.token1In >= d1.token1In);
  // 1% up from price 1 with constant liquidity: dy = L * (sqrt(1.01) - 1).
  const expected = Number(L) * (Math.sqrt(1.01) - 1);
  assert.ok(Math.abs(Number(d1.token1In) / expected - 1) < 1e-3);
});
