import { encodeAbiParameters, encodeFunctionData, parseAbi } from "viem";
import type { Hex, PoolKey, Tx } from "./liquidity-tx";

// Uniswap's Universal Router and v4 Quoter on Elysium. Both were checked on chain: the router is the
// busiest swap sender and points at the PoolManager and PositionManager used here; the quoter points
// at the same PoolManager.
export const UNIVERSAL_ROUTER = "0xa13f7611115752deb2b13813bdde16a5073e4b45" as const;
export const V4_QUOTER = "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5" as const;
const NATIVE = "0x0000000000000000000000000000000000000000";

// Universal Router command codes, and v4 router action codes, as used by live swaps on Elysium.
const CMD = { SWEEP: 0x04, PAY_PORTION: 0x06, V4_SWAP: 0x10 };
const ACT = { SWAP_EXACT_IN: 0x07, SETTLE_ALL: 0x0c, TAKE: 0x0e, TAKE_ALL: 0x0f };
/** The router's stand-in address for "whoever sent this transaction". */
const MSG_SENDER = "0x0000000000000000000000000000000000000001";

const routerAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
export const quoterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);

/** The router's stand-in address for itself. */
const ADDRESS_THIS = "0x0000000000000000000000000000000000000002";
/**
 * Platform fee on a swap: `bips` hundredths of a percent of what the swap pays out, sent to `recipient`
 * by the router in the same transaction. The rest goes to the sender.
 */
export interface SwapFee { recipient: Hex; bips: number }
const three = [{ type: "address" }, { type: "address" }, { type: "uint256" }] as const;
/** What is left of `gross` after the platform fee, rounded the way the router rounds. */
export const afterFee = (gross: bigint, fee?: SwapFee | null) => (fee ? gross - (gross * BigInt(fee.bips)) / 10_000n : gross);

const pack = (codes: number[]) => `0x${codes.map((c) => c.toString(16).padStart(2, "0")).join("")}` as Hex;

/** Call data that asks the quoter what `amountIn` buys right now, hooks included. Meant for eth_call. */
export function quoteCall(key: PoolKey, zeroForOne: boolean, amountIn: bigint): { to: Hex; data: Hex } {
  return { to: V4_QUOTER, data: encodeFunctionData({ abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }] }) };
}

/**
 * Swaps exactly `amountIn` of one side of the pool for at least `minOut` of the other, paid from and
 * delivered to the sender. Native HYPE is sent as value; an ERC-20 is pulled through Permit2.
 * With `fee`, the output first lands in the router, the fee share is paid out, and the sender must
 * still receive at least `minOut` or the whole transaction reverts.
 */
export function buildSwap(a: { key: PoolKey; zeroForOne: boolean; amountIn: bigint; minOut: bigint; deadline: bigint; fee?: SwapFee | null }): Tx {
  const tokenIn = a.zeroForOne ? a.key.currency0 : a.key.currency1;
  const tokenOut = a.zeroForOne ? a.key.currency1 : a.key.currency0;
  const swap = encodeAbiParameters(
    [{
      type: "tuple",
      components: [
        { name: "currencyIn", type: "address" },
        { name: "path", type: "tuple[]", components: [{ name: "intermediateCurrency", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }, { name: "hookData", type: "bytes" }] },
        { name: "maxHopSlippage", type: "uint256[]" },
        { name: "amountIn", type: "uint128" },
        { name: "amountOutMinimum", type: "uint128" },
      ],
    }],
    [{ currencyIn: tokenIn, path: [{ intermediateCurrency: tokenOut, fee: a.key.fee, tickSpacing: a.key.tickSpacing, hooks: a.key.hooks, hookData: "0x" }], maxHopSlippage: [], amountIn: a.amountIn, amountOutMinimum: a.minOut }],
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [tokenIn, a.amountIn]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [tokenOut, a.minOut]);
  // With a fee the router keeps the whole output for a moment (amount 0 = everything the swap is owed).
  const takeAll = a.fee ? encodeAbiParameters(three, [tokenOut, ADDRESS_THIS, 0n]) : take;
  const v4 = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [pack([ACT.SWAP_EXACT_IN, ACT.SETTLE_ALL, a.fee ? ACT.TAKE : ACT.TAKE_ALL]), [swap, settle, takeAll]]);
  const native = tokenIn.toLowerCase() === NATIVE;
  const commands = [CMD.V4_SWAP], inputs: Hex[] = [v4];
  if (a.fee) {
    commands.push(CMD.PAY_PORTION, CMD.SWEEP);
    inputs.push(encodeAbiParameters(three, [tokenOut, a.fee.recipient, BigInt(a.fee.bips)]), encodeAbiParameters(three, [tokenOut, MSG_SENDER, a.minOut]));
  }
  if (native) { commands.push(CMD.SWEEP); inputs.push(encodeAbiParameters(three, [NATIVE, MSG_SENDER, 0n])); }
  return { to: UNIVERSAL_ROUTER, data: encodeFunctionData({ abi: routerAbi, functionName: "execute", args: [pack(commands), inputs, a.deadline] }), value: native ? a.amountIn : 0n };
}

// ---- Uniswap v3 pools, through the same Universal Router ----
export const V3_QUOTER = "0x204faca1764b154221e35c0d20abb3c525710498" as const; // QuoterV2; its factory() is the v3 factory indexed here
export const WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81" as const;
const CMD3 = { V3_SWAP_EXACT_IN: 0x00, WRAP_ETH: 0x0b, UNWRAP_WETH: 0x0c };
export const quoterV2Abi = parseAbi([
  "struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

export function quoteCallV3(tokenIn: Hex, tokenOut: Hex, fee: number, amountIn: bigint): { to: Hex; data: Hex } {
  return { to: V3_QUOTER, data: encodeFunctionData({ abi: quoterV2Abi, functionName: "quoteExactInputSingle", args: [{ tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0n }] }) };
}

/**
 * Exact-input swap in one v3 pool. When the side paid in is WHYPE the sender pays native HYPE and the
 * router wraps it; when the side received is WHYPE the router unwraps it and sends native HYPE.
 * Any other token paid in is pulled through Permit2.
 */
/** `keepWrapped` trades WHYPE as the ERC-20 it is (paid through Permit2, received as WHYPE) instead of wrapping and unwrapping HYPE. */
export function buildSwapV3(a: { tokenIn: Hex; tokenOut: Hex; fee: number; amountIn: bigint; minOut: bigint; deadline: bigint; keepWrapped?: boolean; platformFee?: SwapFee | null }): Tx {
  const nativeIn = !a.keepWrapped && a.tokenIn.toLowerCase() === WHYPE, nativeOut = !a.keepWrapped && a.tokenOut.toLowerCase() === WHYPE;
  const path = `0x${a.tokenIn.slice(2)}${a.fee.toString(16).padStart(6, "0")}${a.tokenOut.slice(2)}`.toLowerCase() as Hex;
  const swap = encodeAbiParameters(
    // This router version takes a sixth field, per-hop price limits; live swaps leave it empty.
    [{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }],
    [nativeOut || a.platformFee ? ADDRESS_THIS : MSG_SENDER, a.amountIn, a.minOut, path, !nativeIn, []],
  );
  const two = [{ type: "address" }, { type: "uint256" }] as const;
  const commands: number[] = [], inputs: Hex[] = [];
  if (nativeIn) { commands.push(CMD3.WRAP_ETH); inputs.push(encodeAbiParameters(two, [ADDRESS_THIS, a.amountIn])); }
  commands.push(CMD3.V3_SWAP_EXACT_IN); inputs.push(swap);
  if (a.platformFee) {
    // The output sits in the router: unwrap it there when HYPE is wanted, pay the fee share, send the rest on.
    const out = nativeOut ? NATIVE : a.tokenOut;
    if (nativeOut) { commands.push(CMD3.UNWRAP_WETH); inputs.push(encodeAbiParameters(two, [ADDRESS_THIS, 0n])); }
    commands.push(CMD.PAY_PORTION, CMD.SWEEP);
    inputs.push(encodeAbiParameters(three, [out, a.platformFee.recipient, BigInt(a.platformFee.bips)]), encodeAbiParameters(three, [out, MSG_SENDER, a.minOut]));
  } else if (nativeOut) { commands.push(CMD3.UNWRAP_WETH); inputs.push(encodeAbiParameters(two, [MSG_SENDER, a.minOut])); }
  return { to: UNIVERSAL_ROUTER, data: encodeFunctionData({ abi: routerAbi, functionName: "execute", args: [pack(commands), inputs, a.deadline] }), value: nativeIn ? a.amountIn : 0n };
}
