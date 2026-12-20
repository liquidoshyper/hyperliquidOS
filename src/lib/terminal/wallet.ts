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

const CHAIN_HEX = "0x1863d"; // Elysium, 99901

/** Connects (or reuses) the wallet and makes sure it is on Elysium. Throws an Error with a message fit to show. */
export async function session(): Promise<{ eth: Eth; from: `0x${string}` }> {
  const eth = await resolveProvider();
  if (!eth) throw new Error("No browser wallet found. Use Connect wallet first.");
  let from: string | undefined;
  try { from = ((await eth.request({ method: "eth_requestAccounts" })) as string[])?.[0]?.toLowerCase(); }
  catch { throw new Error("The wallet request was cancelled."); }
  if (!from) throw new Error("The wallet did not share an address.");
  if (((await eth.request({ method: "eth_chainId" })) as string).toLowerCase() !== CHAIN_HEX) {
    try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }); }
    catch { throw new Error("Switch the wallet to Elysium and try again."); }
  }
  return { eth, from: from as `0x${string}` };
}

type TxLike = { to: string; data: string; value?: bigint };
const wire = (from: string, t: TxLike) => ({ from, to: t.to, data: t.data, value: "0x" + (t.value ?? 0n).toString(16) });

export const readCall = (eth: Eth, to: string, data: string) => eth.request({ method: "eth_call", params: [{ to, data }, "latest"] }) as Promise<`0x${string}`>;
/** Dry run from the wallet's own address. Resolves false when the chain would reject the transaction. */
export const dryRun = (eth: Eth, from: string, t: TxLike) => eth.request({ method: "eth_call", params: [wire(from, t), "latest"] }).then(() => true, () => false);
export const sendTx = (eth: Eth, from: string, t: TxLike) => eth.request({ method: "eth_sendTransaction", params: [wire(from, t)] }) as Promise<`0x${string}`>;

/** Waits until a transaction is mined. Resolves true when it succeeded, false when it reverted or did not appear in time. */
export async function mined(eth: Eth, hash: string, timeoutMs = 90_000): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const r = (await eth.request({ method: "eth_getTransactionReceipt", params: [hash] }).catch(() => null)) as { status?: string } | null;
    if (r) return r.status === "0x1";
    await new Promise((ok) => setTimeout(ok, 1200));
  }
  return false;
}
