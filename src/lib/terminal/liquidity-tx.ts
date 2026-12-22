import { encodeAbiParameters, encodeFunctionData, parseAbi } from "viem";
import { POSITION_MANAGER } from "./collect";
import { getSqrtPriceAtTick, MAX_TICK, MIN_TICK, Q96 } from "./tickmath";

export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;
export const STATE_VIEW = "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE" as const;
const NATIVE = "0x0000000000000000000000000000000000000000";

// Action codes from @uniswap/v4-periphery 1.0.3, src/libraries/Actions.sol.
const A = { INCREASE_LIQUIDITY: 0x00, DECREASE_LIQUIDITY: 0x01, MINT_POSITION: 0x02, SETTLE_PAIR: 0x0d, TAKE_PAIR: 0x11, SWEEP: 0x14 };

const positionManager = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);
export const erc20Abi = parseAbi(["function approve(address spender, uint256 amount) returns (bool)", "function allowance(address owner, address spender) view returns (uint256)", "function balanceOf(address) view returns (uint256)"]);
export const permit2Abi = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)", "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)"]);
export const stateViewAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

export type Hex = `0x${string}`;
export interface PoolKey { currency0: Hex; currency1: Hex; fee: number; tickSpacing: number; hooks: Hex }
export interface Tx { to: Hex; data: Hex; value: bigint }

const pack = (codes: number[]) => `0x${codes.map((c) => c.toString(16).padStart(2, "0")).join("")}` as Hex;
const unlock = (codes: number[], params: Hex[], deadline: bigint, value = 0n): Tx => ({
  to: POSITION_MANAGER,
  data: encodeFunctionData({ abi: positionManager, functionName: "modifyLiquidities", args: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [pack(codes), params]), deadline] }),
  value,
});

/** Nearest usable tick at or below `tick` for this spacing, kept inside the chain's limits. */
export function alignTick(tick: number, spacing: number, up = false): number {
  const t = (up ? Math.ceil(tick / spacing) : Math.floor(tick / spacing)) * spacing;
  const lo = Math.ceil(MIN_TICK / spacing) * spacing, hi = Math.floor(MAX_TICK / spacing) * spacing;
  return Math.min(Math.max(t, lo), hi);
}

/** Token amounts a position of `liquidity` needs at the current price, rounded up (what the pool will ask for). */
export function amountsForLiquidity(sqrtP: bigint, tickLower: number, tickUpper: number, liquidity: bigint): { amount0: bigint; amount1: bigint } {
  const a = getSqrtPriceAtTick(tickLower), b = getSqrtPriceAtTick(tickUpper);
  const p = sqrtP < a ? a : sqrtP > b ? b : sqrtP;
  const up = (n: bigint, d: bigint) => (n === 0n ? 0n : (n - 1n) / d + 1n);
  const amount0 = p < b ? up(up(liquidity * Q96 * (b - p), b), p) : 0n;
  const amount1 = p > a ? up(liquidity * (p - a), Q96) : 0n;
  return { amount0, amount1 };
}

/** Largest liquidity that fits inside both budgets at the current price. A side the range does not use is ignored. */
export function liquidityForAmounts(sqrtP: bigint, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint): bigint {
  const a = getSqrtPriceAtTick(tickLower), b = getSqrtPriceAtTick(tickUpper);
  const l0 = (lo: bigint) => (amount0 * ((lo * b) / Q96)) / (b - lo);
  const l1 = (hi: bigint) => (amount1 * Q96) / (hi - a);
  if (sqrtP <= a) return l0(a);
  if (sqrtP >= b) return l1(b);
  const x = l0(sqrtP), y = l1(sqrtP);
  return x < y ? x : y;
}

/**
 * Opens a new position. The pool pulls exactly what the liquidity needs, never more than the two maxima;
 * for a pool with native HYPE the maximum is sent as value and whatever is left is swept back to the owner.
 */
export function buildMint(a: { key: PoolKey; tickLower: number; tickUpper: number; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; owner: Hex; deadline: bigint }): Tx {
  const mint = encodeAbiParameters(
    [
      { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] },
      { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" },
    ],
    [a.key, a.tickLower, a.tickUpper, a.liquidity, a.amount0Max, a.amount1Max, a.owner, "0x"],
  );
  const pair = encodeAbiParameters([{ type: "address" }, { type: "address" }], [a.key.currency0, a.key.currency1]);
  const native = a.key.currency0.toLowerCase() === NATIVE;
  if (!native) return unlock([A.MINT_POSITION, A.SETTLE_PAIR], [mint, pair], a.deadline);
  const sweep = encodeAbiParameters([{ type: "address" }, { type: "address" }], [NATIVE, a.owner]);
  return unlock([A.MINT_POSITION, A.SETTLE_PAIR, A.SWEEP], [mint, pair, sweep], a.deadline, a.amount0Max);
}

/** Adds `liquidity` to an existing position; same settlement as a mint. Only the position's owner (or an approved address) can. */
export function buildIncrease(a: { tokenId: bigint; liquidity: bigint; amount0Max: bigint; amount1Max: bigint; currency0: Hex; currency1: Hex; payer: Hex; deadline: bigint }): Tx {
  const inc = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [a.tokenId, a.liquidity, a.amount0Max, a.amount1Max, "0x"]);
  const pair = encodeAbiParameters([{ type: "address" }, { type: "address" }], [a.currency0, a.currency1]);
  if (a.currency0.toLowerCase() !== NATIVE) return unlock([A.INCREASE_LIQUIDITY, A.SETTLE_PAIR], [inc, pair], a.deadline);
  const sweep = encodeAbiParameters([{ type: "address" }, { type: "address" }], [NATIVE, a.payer]);
  return unlock([A.INCREASE_LIQUIDITY, A.SETTLE_PAIR, A.SWEEP], [inc, pair, sweep], a.deadline, a.amount0Max);
}

/** Withdraws `liquidity` from a position (plus its earned fees) to the recipient, reverting below the two minima. */
export function buildDecrease(a: { tokenId: bigint; liquidity: bigint; amount0Min: bigint; amount1Min: bigint; currency0: Hex; currency1: Hex; recipient: Hex; deadline: bigint }): Tx {
  const dec = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [a.tokenId, a.liquidity, a.amount0Min, a.amount1Min, "0x"]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [a.currency0, a.currency1, a.recipient]);
  return unlock([A.DECREASE_LIQUIDITY, A.TAKE_PAIR], [dec, take], a.deadline);
}

/** The two approvals an ERC-20 needs before a Uniswap contract can pull it: token to Permit2, then Permit2 to the spender (the PositionManager unless another is named). Exact amounts, short expiry. */
export function buildApprovals(token: Hex, amount: bigint, expiration: number, spender: Hex = POSITION_MANAGER): { erc20: Tx; permit2: Tx } {
  return {
    erc20: { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [PERMIT2, amount] }), value: 0n },
    permit2: { to: PERMIT2, data: encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [token, spender, amount, expiration] }), value: 0n },
  };
}

/**
 * The swap that turns `have0` + `have1` into the mix a position over [tickLower, tickUpper] takes at this
 * price, valuing both at the pool price (fee and price impact ignored, so a little of one token is left over).
 * Null when the tokens already match within 0.5% of their value.
 */
export function rebalanceSwap(sqrtP: bigint, tickLower: number, tickUpper: number, have0: bigint, have1: bigint): { zeroForOne: boolean; amountIn: bigint } | null {
  const worth1 = (a0: bigint) => (a0 * sqrtP * sqrtP) >> 192n; // token 0 valued in token 1
  const unit = amountsForLiquidity(sqrtP, tickLower, tickUpper, 1n << 96n);
  const total = worth1(have0) + have1, denom = worth1(unit.amount0) + unit.amount1;
  if (total <= 0n || denom <= 0n) return null;
  const want0 = (total * unit.amount0) / denom, want1 = (total * unit.amount1) / denom;
  const zeroForOne = have0 > want0;
  const amountIn = zeroForOne ? have0 - want0 : have1 - want1;
  if (amountIn <= 0n || (zeroForOne ? worth1(amountIn) : amountIn) * 200n < total) return null;
  return { zeroForOne, amountIn };
}
