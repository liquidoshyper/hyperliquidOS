// HYLQ tokenomics: where platform revenue goes. One place for the page, the landing card and the lists.

/** The first HYLQ token. It is no longer the platform's token: it is left out of lists and carries no HYLQ branding. */
export const RETIRED_HYLQ = "0x21b49410d4d57b2dd4bac12742566946d4bbda08";
/** True for a pool row that holds the retired token. */
/** The HYLQ/KNTQ pool, shown first on Pools and opened first on Swap. */
export const HYLQ_POOL = "0x49fb5a47f95b83a4d6636880756054c5a5edc359a5d1c7ad969191472218d099";
export const holdsRetired = (a: string, b: string) => a.toLowerCase() === RETIRED_HYLQ || b.toLowerCase() === RETIRED_HYLQ;

/**
 * Contract address of the new HYLQ token. Empty until it is deployed: set HYLQ_TOKEN_ADDRESS on the web
 * service and the Tokenomics page shows it, with no code change.
 */
export function hylqToken(): `0x${string}` | null {
  const v = (process.env.HYLQ_TOKEN_ADDRESS ?? "").trim().toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(v) && v !== RETIRED_HYLQ ? (v as `0x${string}`) : null;
}

export interface Share { key: "burn" | "growth" | "holders"; pct: number; name: string; short: string; color: string; what: string; how: string }
/** Split of every dollar of platform revenue. Colours checked for colour-blind separation on the dark surface. */
export const SPLIT: Share[] = [
  { key: "burn", pct: 80, name: "Buyback and burn", short: "Burn", color: "#0FAE80", what: "Buys HYLQ on the open market and destroys it.", how: "Bought through the HYLQ pool on Elysium, then sent to a burn address. Every burn is a public transaction." },
  { key: "growth", pct: 15, name: "Growth", short: "Growth", color: "#8B7CF6", what: "Pays for campaigns, rewards for users and building the platform.", how: "Spent from the treasury on campaigns, points seasons and development." },
  { key: "holders", pct: 5, name: "Holders", short: "Holders", color: "#C99400", what: "Goes to wallets that hold HYLQ.", how: "Sent directly to wallets that hold HYLQ." },
];
