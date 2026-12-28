// Where the platform earns, in one place.
import type { SwapFee } from "./swap-tx";

/** Platform fee on swaps made through the Terminal: 0.25% of what the swap pays out. */
export const SWAP_FEE_BIPS = 25;
/**
 * Treasury wallet the swap fee is paid to. While this is empty no fee is taken and swaps go out
 * exactly as before. The split of what arrives here (80% HYLQ buyback and burn, 15% growth, 5% holders;
 * see tokenomics.ts) is carried out from that wallet, not by this code.
 */
export const FEE_RECIPIENT: string = "0x3b4f9a424aeca0F3275981d5eAd349c62ec9BD85";

export function swapFee(): SwapFee | null {
  return /^0x[0-9a-fA-F]{40}$/.test(FEE_RECIPIENT) ? { recipient: FEE_RECIPIENT as `0x${string}`, bips: SWAP_FEE_BIPS } : null;
}

/** Platform share of the trading fees collected by vaults the factory creates: 10%. */
export const VAULT_FEE_BIPS = 1000;
/**
 * The HylqVaultFactory on Elysium. Empty until it is deployed; while it is empty the Terminal offers
 * to deploy it and no vault can be created from a pool page.
 */
export const VAULT_FACTORY: string = "0xef49c91e17b5590513131f27cb130ef42c5ed7fc";
export const vaultFactory = (): `0x${string}` | null => (/^0x[0-9a-fA-F]{40}$/.test(VAULT_FACTORY) ? (VAULT_FACTORY.toLowerCase() as `0x${string}`) : null);
