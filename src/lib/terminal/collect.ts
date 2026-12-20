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
