import { encodeAbiParameters, encodeFunctionData, parseAbi } from "viem";

/** Uniswap v4 PositionManager on Elysium. The only contract a collect transaction is ever sent to. */
export const POSITION_MANAGER = "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518" as const;
export const ELYSIUM_CHAIN_ID = 99901;

// Action codes from @uniswap/v4-periphery 1.0.3, src/libraries/Actions.sol.
const DECREASE_LIQUIDITY = 0x01;
const TAKE_PAIR = 0x11;

const positionManager = parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]);

export interface CollectRequest {
  tokenId: bigint;
  currency0: `0x${string}`;
  currency1: `0x${string}`;
  /** Where the fees go. The page always passes the connected wallet itself. */
  recipient: `0x${string}`;
  /** Unix seconds after which the transaction can no longer be mined. */
  deadline: bigint;
}

/**
 * Calldata that collects a position's earned fees and leaves its liquidity untouched:
 * a decrease of zero liquidity (which credits the fees), then a take of both currencies to the recipient.
 * No token approval is involved and no value is sent.
 */
export function buildCollect(req: CollectRequest): { to: `0x${string}`; data: `0x${string}`; value: 0n } {
  const actions = `0x${[DECREASE_LIQUIDITY, TAKE_PAIR].map((a) => a.toString(16).padStart(2, "0")).join("")}` as const;
  const decrease = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
    [req.tokenId, 0n, 0n, 0n, "0x"],
  );
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [req.currency0, req.currency1, req.recipient]);
  const unlockData = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, [decrease, take]]);
  return { to: POSITION_MANAGER, data: encodeFunctionData({ abi: positionManager, functionName: "modifyLiquidities", args: [unlockData, req.deadline] }), value: 0n };
}

/** Uniswap v3 NonfungiblePositionManager on Elysium. v3 collect and remove transactions go only here. */
export const V3_POSITION_MANAGER = "0xF025e0Fe9E331A0eF05c2ad3C4E9C64b625cda6f" as const;
const MAX128 = (1n << 128n) - 1n;
export const v3ManagerAbi = parseAbi([
  "struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }",
  "struct DecreaseParams { uint256 tokenId; uint128 liquidity; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }",
  "function collect(CollectParams params) payable returns (uint256 amount0, uint256 amount1)",
  "function decreaseLiquidity(DecreaseParams params) payable returns (uint256 amount0, uint256 amount1)",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);
export const v3PoolAbi = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)"]);

function collectV3Data(tokenId: bigint, recipient: `0x${string}`) {
  return encodeFunctionData({ abi: v3ManagerAbi, functionName: "collect", args: [{ tokenId, recipient, amount0Max: MAX128, amount1Max: MAX128 }] });
}

/** Collects everything a v3 position is owed to the recipient. Liquidity stays; WHYPE arrives as WHYPE. */
export function buildCollectV3(req: { tokenId: bigint; recipient: `0x${string}` }): { to: `0x${string}`; data: `0x${string}`; value: 0n } {
  return { to: V3_POSITION_MANAGER, data: collectV3Data(req.tokenId, req.recipient), value: 0n };
}

/** Withdraws `liquidity` from a v3 position and pays it out, with the fees, in the same transaction. */
export function buildDecreaseV3(req: { tokenId: bigint; liquidity: bigint; amount0Min: bigint; amount1Min: bigint; recipient: `0x${string}`; deadline: bigint }): { to: `0x${string}`; data: `0x${string}`; value: 0n } {
  const decrease = encodeFunctionData({ abi: v3ManagerAbi, functionName: "decreaseLiquidity", args: [{ tokenId: req.tokenId, liquidity: req.liquidity, amount0Min: req.amount0Min, amount1Min: req.amount1Min, deadline: req.deadline }] });
  return { to: V3_POSITION_MANAGER, data: encodeFunctionData({ abi: v3ManagerAbi, functionName: "multicall", args: [[decrease, collectV3Data(req.tokenId, req.recipient)]] }), value: 0n };
}

const v3MintAbi = parseAbi([
  "struct MintParams { address token0; address token1; uint24 fee; int24 tickLower; int24 tickUpper; uint256 amount0Desired; uint256 amount1Desired; uint256 amount0Min; uint256 amount1Min; address recipient; uint256 deadline; }",
  "function mint(MintParams params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function refundETH() payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
]);

/**
 * Opens a new v3 position owned by `recipient`. `value` is the HYPE sent to pay the WHYPE side (0 when
 * neither token is WHYPE or the wallet pays in WHYPE); whatever the mint does not use is refunded.
 */
export function buildMintV3(a: { token0: `0x${string}`; token1: `0x${string}`; fee: number; tickLower: number; tickUpper: number; amount0Desired: bigint; amount1Desired: bigint; amount0Min: bigint; amount1Min: bigint; recipient: `0x${string}`; deadline: bigint; value: bigint }): { to: `0x${string}`; data: `0x${string}`; value: bigint } {
  const { value, ...params } = a;
  const mint = encodeFunctionData({ abi: v3MintAbi, functionName: "mint", args: [params] });
  if (value === 0n) return { to: V3_POSITION_MANAGER, data: mint, value };
  return { to: V3_POSITION_MANAGER, data: encodeFunctionData({ abi: v3MintAbi, functionName: "multicall", args: [[mint, encodeFunctionData({ abi: v3MintAbi, functionName: "refundETH" })]] }), value };
}

const v3IncreaseAbi = parseAbi([
  "struct IncreaseParams { uint256 tokenId; uint256 amount0Desired; uint256 amount1Desired; uint256 amount0Min; uint256 amount1Min; uint256 deadline; }",
  "function increaseLiquidity(IncreaseParams params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function refundETH() payable",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
]);

/** Adds to an existing v3 position. `value` pays the WHYPE side in HYPE, as in buildMintV3. */
export function buildIncreaseV3(a: { tokenId: bigint; amount0Desired: bigint; amount1Desired: bigint; amount0Min: bigint; amount1Min: bigint; deadline: bigint; value: bigint }): { to: `0x${string}`; data: `0x${string}`; value: bigint } {
  const { value, ...params } = a;
  const inc = encodeFunctionData({ abi: v3IncreaseAbi, functionName: "increaseLiquidity", args: [params] });
  if (value === 0n) return { to: V3_POSITION_MANAGER, data: inc, value };
  return { to: V3_POSITION_MANAGER, data: encodeFunctionData({ abi: v3IncreaseAbi, functionName: "multicall", args: [[inc, encodeFunctionData({ abi: v3IncreaseAbi, functionName: "refundETH" })]] }), value };
}
