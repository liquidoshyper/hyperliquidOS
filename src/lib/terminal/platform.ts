// Where the platform earns, in one place.
import type { SwapFee } from "./swap-tx";

/** Platform fee on swaps made through the Terminal: 0.25% of what the swap pays out. */
export const SWAP_FEE_BIPS = 25;
/**
 * Treasury wallet the swap fee is paid to. While this is empty no fee is taken and swaps go out
 * exactly as before. The split of what arrives here (HYLQ buyback, KNTQ buyback, user rewards) is
 * carried out from that wallet, not by this code.
 */
export const FEE_RECIPIENT: string = "0x3b4f9a424aeca0F3275981d5eAd349c62ec9BD85";

export function swapFee(): SwapFee | null {
  return /^0x[0-9a-fA-F]{40}$/.test(FEE_RECIPIENT) ? { recipient: FEE_RECIPIENT as `0x${string}`, bips: SWAP_FEE_BIPS } : null;
}
