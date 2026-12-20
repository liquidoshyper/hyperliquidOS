import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSqrtPriceAtTick, isqrt, Q96 } from '../src/math/tick.js';
import { computePrices, formatUsdPerToken, usdMicros, virtualReserves, X36, type PricedPool } from '../src/pricing.js';
import type { Hex } from '../src/types.js';

const ZERO = '0x0000000000000000000000000000000000000000' as Hex;
const WHYPE = '0xba876237b0f021a6c6d852d6c26e107997cc5e81' as Hex;
const USDC = '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65' as Hex;
const TOKEN = '0x21b49410d4d57b2dd4bac12742566946d4bbda08' as Hex;
const HOOK = '0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec' as Hex;
const cfg = { usdc: USDC, usdcDecimals: 6, hype: [ZERO, WHYPE], minDepthUsd: 1000n };
const id = (n: number) => ('0x' + n.toString(16).padStart(64, '0')) as Hex;

/** sqrtPriceX96 for a pool where 1 whole token0 (dec0) costs `price` whole token1 (dec1); price as [num, den]. */
const sqrtFor = (num: bigint, den: bigint, dec0: number, dec1: number) =>
  isqrt((num * 10n ** BigInt(dec1) * Q96 * Q96) / (den * 10n ** BigInt(dec0)));

/** Liquidity whose token1 virtual reserve is `reserve1` raw units at this price. */
const liqFor1 = (reserve1: bigint, sqrtP: bigint) => (reserve1 * Q96) / sqrtP;

const hypeUsdc = (n: number, usd: bigint, usdcDepth: bigint, hooks: Hex = ZERO): PricedPool => {
  const sp = sqrtFor(usd, 1n, 18, 6);
  return { poolId: id(n), currency0: ZERO, currency1: USDC, hooks, sqrtPriceX96: sp, liquidity: liqFor1(usdcDepth * 10n ** 6n, sp) };
};

const usdOf = (p: bigint, decimals: number) => Number(formatUsdPerToken(p, decimals));

test('USDC is one dollar and HYPE comes from the deepest hook-free HYPE/USDC pool', () => {
  const prices = computePrices(
    [hypeUsdc(1, 60n, 5_000n), hypeUsdc(2, 66n, 500_000n), hypeUsdc(3, 90n, 9_000_000n, HOOK)],
    cfg,
  );
  assert.equal(prices.get(USDC)?.usdX36PerRaw, X36 / 10n ** 6n);
  assert.equal(prices.get(ZERO)?.sourcePool, id(2)); // deeper than pool 1; pool 3 has a hook
  assert.ok(Math.abs(usdOf(prices.get(ZERO)!.usdX36PerRaw, 18) - 66) < 1e-6);
  assert.equal(prices.get(WHYPE)?.usdX36PerRaw, prices.get(ZERO)?.usdX36PerRaw);
});

test('a thin reference pool gives no HYPE price', () => {
  const prices = computePrices([hypeUsdc(1, 66n, 999n)], cfg);
  assert.equal(prices.has(ZERO), false);
  assert.equal(prices.size, 1);
});

test('a token is priced through its deepest HYPE pool, hooks allowed', () => {
  // 1 HYPE = 4,000,000 TOKEN, so with HYPE at 66 USD one TOKEN is 0.0000165 USD.
  const sp = sqrtFor(4_000_000n, 1n, 18, 18);
  const deep: PricedPool = { poolId: id(10), currency0: ZERO, currency1: TOKEN, hooks: HOOK, sqrtPriceX96: sp, liquidity: (100n * 10n ** 18n * sp) / Q96 };
  // A shallower pool quoting a very different price must be ignored.
  const sp2 = sqrtFor(1_000n, 1n, 18, 18);
  const shallow: PricedPool = { poolId: id(11), currency0: ZERO, currency1: TOKEN, hooks: ZERO, sqrtPriceX96: sp2, liquidity: (20n * 10n ** 18n * sp2) / Q96 };
  assert.equal(virtualReserves(deep).reserve0 / 10n ** 16n, 10_000n); // about 100 HYPE of depth
  const prices = computePrices([hypeUsdc(1, 66n, 500_000n), shallow, deep], cfg);
  const p = prices.get(TOKEN)!;
  assert.equal(p.sourcePool, id(10));
  assert.ok(Math.abs(usdOf(p.usdX36PerRaw, 18) / 0.0000165 - 1) < 1e-6);
  // 1,000,000 whole tokens are worth 16.5 USD.
  assert.ok(Math.abs(Number(usdMicros(10n ** 24n, p.usdX36PerRaw)) / 16_500_000 - 1) < 1e-6);
});

test('a token as currency0 against USDC, and no price below the depth floor', () => {
  const OTHER = '0x0000000000000000000000000000000000000abc' as Hex; // sorts below USDC
  const sp = sqrtFor(5n, 2n, 8, 6); // 2.5 USDC per token with 8 decimals
  const pool: PricedPool = { poolId: id(20), currency0: OTHER, currency1: USDC, hooks: ZERO, sqrtPriceX96: sp, liquidity: liqFor1(2_000n * 10n ** 6n, sp) };
  const prices = computePrices([pool], cfg);
  assert.ok(Math.abs(usdOf(prices.get(OTHER)!.usdX36PerRaw, 8) - 2.5) < 1e-6);
  const thin = { ...pool, liquidity: liqFor1(900n * 10n ** 6n, sp) };
  assert.equal(computePrices([thin], cfg).has(OTHER), false);
});

test('prices at extreme ticks stay finite integers', () => {
  for (const tick of [-800000, 800000]) {
    const pool: PricedPool = { poolId: id(30), currency0: ZERO, currency1: TOKEN, hooks: ZERO, sqrtPriceX96: getSqrtPriceAtTick(tick), liquidity: 10n ** 30n };
    const prices = computePrices([hypeUsdc(1, 66n, 500_000n), pool], cfg);
    const p = prices.get(TOKEN);
    if (p) assert.ok(p.usdX36PerRaw > 0n);
  }
});

test('formatUsdPerToken', () => {
  assert.equal(formatUsdPerToken(X36 / 10n ** 6n, 6), '1');
  assert.equal(formatUsdPerToken((X36 * 5n) / (2n * 10n ** 8n), 8), '2.5');
  assert.equal(formatUsdPerToken(0n, 18), '0');
});
