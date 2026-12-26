"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useId, useRef, useState } from "react";
import { short } from "@/lib/terminal/format";
import { type Announced, discover, forget, legacyProvider, remember, saved } from "@/lib/terminal/wallet";

// Wallets shown even when they are not installed, so the list always looks the same.
const CATALOG = [
  { rdns: "io.metamask", name: "MetaMask", icon: "/icons/metamask.svg", url: "https://metamask.io/download" },
  { rdns: "io.rabby", name: "Rabby", icon: "/icons/rabby.svg", url: "https://rabby.io" },
  { rdns: "com.okex.wallet", name: "OKX Wallet", icon: "/icons/okx.svg", url: "https://www.okx.com/web3" },
  { rdns: "com.coinbase.wallet", name: "Coinbase Wallet", icon: "/icons/coinbase.svg", url: "https://www.coinbase.com/wallet" },
  { rdns: "com.trustwallet.app", name: "Trust Wallet", icon: "/icons/trust.svg", url: "https://trustwallet.com" },
];

/** Opens a wallet picker. Connecting only reads the address; nothing is signed or sent. */
export function ConnectWallet({ compact = false, after }: { compact?: boolean; after?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [wallets, setWallets] = useState<Announced[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [legacy, setLegacy] = useState<ReturnType<typeof legacyProvider>>(null);

  useEffect(() => {
    setAddress(saved()?.address ?? null);
    setLegacy(legacyProvider());
    return discover((w) => setWallets((list) => (list.some((x) => x.rdns === w.rdns) ? list : [...list, w])));
  }, []);

  async function connect(rdns: string, provider: { request: (a: { method: string }) => Promise<unknown> }) {
    setBusy(rdns); setMsg("");
    try {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      const a = accounts?.[0]?.toLowerCase();
      if (!a) { setMsg("The wallet did not share an address."); return; }
      remember(rdns, a);
      // On the airdrop page the visitor came to register, so connecting from the header keeps them there.
      window.location.href = after ?? (window.location.pathname === "/terminal/airdrop" ? "/terminal/airdrop" : `/terminal/positions?owner=${a}`);
    } catch { setMsg("The wallet request was cancelled."); }
    finally { setBusy(null); }
  }

  const found = new Set(wallets.map((w) => w.rdns));
  const fallback = wallets.length === 0 ? legacy : null;
  return (
    <>
      {address ? (
        <span className="cw-on">
          <a className="t-btn ghost" href={`/terminal/positions?owner=${address}`}><i aria-hidden="true" />{short(address)}</a>
          <button type="button" className="cw-off" onClick={() => { forget(); setAddress(null); }}>Disconnect</button>
        </span>
      ) : (
        <button type="button" className={compact ? "t-btn ghost" : "t-btn"} onClick={() => dialog.current?.showModal()}>Connect wallet</button>
      )}
      <dialog ref={dialog} className="cw" aria-labelledby={titleId} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="cw-box">
          <div className="cw-head"><h2 id={titleId}>Connect a wallet</h2><button type="button" className="cw-x" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
          <p className="cw-lead">Connecting only shares your address. Nothing is signed or sent.</p>
          <ul className="cw-list">
            {wallets.map((w) => (
              <li key={w.uuid}><button type="button" disabled={busy !== null} onClick={() => connect(w.rdns, w.provider)}>
                {w.icon ? <img src={w.icon} alt="" width={32} height={32} /> : <span className="cw-blank" aria-hidden="true" />}
                <span>{w.name}</span><em className="on">{busy === w.rdns ? "Waiting…" : "Detected"}</em>
              </button></li>
            ))}
            {fallback && (
              <li><button type="button" disabled={busy !== null} onClick={() => connect("legacy", fallback)}>
                <span className="cw-blank" aria-hidden="true" /><span>Browser wallet</span><em className="on">{busy === "legacy" ? "Waiting…" : "Detected"}</em>
              </button></li>
            )}
            {CATALOG.filter((c) => !found.has(c.rdns)).map((c) => (
              <li key={c.rdns}><a href={c.url} target="_blank" rel="noreferrer">
                <img src={c.icon} alt="" width={32} height={32} /><span>{c.name}</span><em>Install</em>
              </a></li>
            ))}
            <li><span className="cw-row" aria-disabled="true">
              <img src="/icons/walletconnect.svg" alt="" width={32} height={32} /><span>WalletConnect</span><em>Soon</em>
            </span></li>
          </ul>
          <p className="cw-msg" role="status">{msg}</p>
        </div>
      </dialog>
    </>
  );
}
