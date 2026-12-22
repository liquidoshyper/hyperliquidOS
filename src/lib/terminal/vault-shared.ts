// What the vault pages and the wallet flows both need. Safe to import in the browser.
import { parseAbi } from "viem";

export const POSITION_MANAGER = "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518" as const;
export const STATE_VIEW = "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE" as const;
export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;
/** Pool a new vault is offered for when none is named: HYPE/USDC 0.3%, the deepest pool without a hook. */
export const DEFAULT_VAULT_POOL = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";
/** The first vault, deployed on its own before the factory existed. Its pool keeps this vault. */
export const FIRST_VAULT = "0xe9443e41655c795644467415a8f22437858d9ec9";
/** The contract refuses a platform share above this. */
export const MAX_FEE_BPS = 2000;

export const vaultAbi = parseAbi([
  "function deposit(uint128 liquidity, uint256 amount0Max, uint256 amount1Max, address to, uint256 deadline) payable returns (uint256 shares, uint256 amount0, uint256 amount1)",
  "function withdraw(uint256 shares, uint256 amount0Min, uint256 amount1Min, address to, uint256 deadline) returns (uint256 amount0, uint256 amount1)",
  "function compound() returns (uint128 liquidityAdded)",
  "function claimPlatformFees() returns (uint256 amount0, uint256 amount1)",
  "function totalAmounts() view returns (uint256 amount0, uint256 amount1)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
]);
