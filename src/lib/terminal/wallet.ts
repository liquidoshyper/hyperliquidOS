// Browser-wallet plumbing shared by the connect dialog and the transaction buttons. Client only.
export type Eth = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
export interface Announced { uuid: string; name: string; icon: string; rdns: string; provider: Eth }

const KEY = "hylq.wallet";

/** Wallets announce themselves (EIP-6963) with their own name and logo. Returns a stop function. */
export function discover(onWallet: (w: Announced) => void): () => void {
  const handler = (e: Event) => {
    const d = (e as CustomEvent).detail as { info?: { uuid?: string; name?: string; icon?: string; rdns?: string }; provider?: Eth } | undefined;
    if (!d?.info?.rdns || !d.provider || typeof d.provider.request !== "function") return;
    // Only inline images are accepted as logos, so a wallet cannot make the page fetch a URL.
    const icon = typeof d.info.icon === "string" && d.info.icon.startsWith("data:image/") ? d.info.icon : "";
    onWallet({ uuid: d.info.uuid ?? d.info.rdns, name: String(d.info.name ?? "Wallet").slice(0, 40), icon, rdns: d.info.rdns, provider: d.provider });
  };
  window.addEventListener("eip6963:announceProvider", handler);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  return () => window.removeEventListener("eip6963:announceProvider", handler);
}

export function legacyProvider(): Eth | null {
  return (window as unknown as { ethereum?: Eth }).ethereum ?? null;
}

export function saved(): { rdns: string; address: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && typeof v.rdns === "string" && /^0x[0-9a-f]{40}$/.test(v.address) ? v : null;
  } catch { return null; }
}
export function remember(rdns: string, address: string) { try { localStorage.setItem(KEY, JSON.stringify({ rdns, address: address.toLowerCase() })); } catch { /* private mode */ } }
export function forget() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }

/** The wallet picked in the connect dialog if it is still installed, otherwise the browser's default wallet. */
export function resolveProvider(): Promise<Eth | null> {
  const want = saved()?.rdns;
  return new Promise((resolve) => {
    let hit: Eth | null = null;
    const stop = discover((w) => { if (w.rdns === want) hit = w.provider; });
    setTimeout(() => { stop(); resolve(hit ?? legacyProvider()); }, want ? 120 : 0);
  });
}
