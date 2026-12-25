"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { Status } from "@/lib/terminal/data";
import { ConnectWallet } from "./ConnectWallet";
import { TokenIcon } from "./TokenIcon";

const I = {
  markets: "M2 13h3V7H2zm4.5 0h3V3h-3zm4.5 0h3V9h-3z",
  pools: "M8 2c2.5 3 4 5 4 7a4 4 0 0 1-8 0c0-2 1.5-4 4-7z",
  tokens: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zm0 3v6M6 6.5h3a1 1 0 0 1 0 2H7a1 1 0 0 0 0 2h3",
  method: "M4 2h6l3 3v9H4zM6 7h5M6 9.5h5M6 12h3",
  api: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 3 7 13",
  positions: "M2 12c2-6 4-6 6 0s4 6 6 0M2 4h12",
  reward: "M8 1.5l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.3 4.2 13.3l.7-4.3-3.1-3 4.3-.6z",
  opt: "M2 13h12M3 10l3-4 3 2 4-6M11.5 2H13v1.5",
  intel: "M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6zM12.5 11l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  lock: "M4 7h8v7H4zM5.5 7V5a2.5 2.5 0 0 1 5 0v2",
};
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

const MAIN = [
  { href: "/terminal", label: "Markets" },
  { href: "/terminal/swap", label: "Swap" },
  { href: "/terminal/pools", label: "Pools" },
  { href: "/terminal/vaults", label: "Vaults" },
  { href: "/terminal/positions", label: "Portfolio" },
];
const MORE = [
  { href: "/terminal/tokens", label: "Tokens", icon: I.tokens },
  { href: "/terminal/optimizer", label: "Optimizer", icon: I.opt },
  { href: "/terminal/intelligence", label: "Intelligence", icon: I.intel },
  { href: "/terminal/tokenomics", label: "Tokenomics", icon: I.tokens },
  { href: "/terminal/rewards", label: "Rewards", icon: I.reward },
  { href: "/terminal/airdrop", label: "Airdrop", icon: I.reward },
<<<<<<< HEAD
=======
  { href: "/terminal/intelligence", label: "Intelligence", icon: I.intel },
  { href: "/terminal/lab", label: "Lab (testnet)", icon: I.intel },
>>>>>>> c7c371b (Precompiles lab (testnet only): HyperCore reads through EL1Read)
  { href: "/terminal/api", label: "API", icon: I.api },
  { href: "/terminal/methodology", label: "Methodology", icon: I.method },
];
const NAV = [...MAIN, ...MORE];
export interface Tick { address: string; symbol: string; priceUsd: number }
const tickPrice = (v: number) => "$" + (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { maximumSignificantDigits: 4 }));

function ageText(s: number | null) {
  if (s === null) return "";
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129_600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

export function Shell({ status, ticker = [], children }: { status: Status; ticker?: Tick[]; children: React.ReactNode }) {
  const path = usePathname() ?? "/terminal";
  const active = [...NAV].reverse().find((n) => path === n.href || path.startsWith(n.href + "/")) ?? NAV[0];
  const lag = status.lagSeconds ?? Infinity;
  const state = !status.ready ? "wait" : lag < 120 ? "ok" : lag < 3600 ? "warn" : "sync";
  const stateText = { wait: "Starting", ok: "Live", warn: "Delayed", sync: "Syncing history" }[state];
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLDetailsElement>(null);
  useEffect(() => { setOpen(false); if (more.current) more.current.open = false; }, [path]);
  // Trade, pool and vault screens put a form over the photo, so the photo steps back there.
  const dim = /^\/terminal\/(swap|pools\/|vaults)/.test(path);
  const inMore = MORE.some((n) => n === active);
  return (
    <div className="sh nx" data-dim={dim ? "" : undefined}>
      <header className="nx-top">
        <a href="/" className="nx-brand"><img src="/hylq-mark.png" alt="" width={24} height={25} /><span>HYLQ</span></a>
        <nav className={open ? "nx-nav open" : "nx-nav"} aria-label="Terminal" id="nx-nav">
          {MAIN.map((n) => <a key={n.href} href={n.href} aria-current={n === active ? "page" : undefined}>{n.label}</a>)}
          <details className="nx-more" ref={more}>
            <summary aria-current={inMore ? "page" : undefined}>{inMore ? active.label : "More"}<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></summary>
            <div className="nx-menu">
              {MORE.map((n) => <a key={n.href} href={n.href} aria-current={n === active ? "page" : undefined}><Icon d={n.icon} />{n.label}</a>)}
            </div>
          </details>
        </nav>
        <form className="nx-search" action="/terminal/pools" method="get" role="search">
          <label className="sr" htmlFor="sh-q">Search by token symbol, token address or pool id</label>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
          <input id="sh-q" name="q" type="search" placeholder="Symbol, address, pool id" maxLength={80} autoComplete="off" />
        </form>
        <span className={`nx-chain ${state}`} role="status" title={status.block !== null ? `Indexed to block ${status.block.toLocaleString("en-US")}` : undefined}><span className="nx-chain-logo" aria-hidden="true">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/icons/elysium.png" alt="" width={20} height={20} /><i /></span>Elysium<em> · {stateText}</em></span>
        <span className="nx-wallet"><ConnectWallet /></span>
        <button type="button" className="nx-burger" aria-expanded={open} aria-controls="nx-nav" aria-label={open ? "Close the menu" : "Open the menu"} onClick={() => setOpen((v) => !v)}>
          <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d={open ? "M3.5 3.5l9 9M12.5 3.5l-9 9" : "M2.5 4.5h11M2.5 8h11M2.5 11.5h11"} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
      </header>
      {status.ready && !status.statsReady && <div className="sh-banner" role="status">The indexer is still reading Elysium&apos;s history. TVL and volume appear once it reaches the newest block.</div>}
      <main className="t-main">{children}</main>
      <footer className="nx-foot">
        <div className="nx-ticker" aria-label="Token prices">
          <div className="nx-ticker-run">
            {[0, 1].map((k) => (
              <span key={k} aria-hidden={k === 1 ? true : undefined}>
                {ticker.map((t) => <a key={t.address} href={`/terminal/pools?token=${t.address}`} tabIndex={k === 1 ? -1 : undefined}><TokenIcon address={t.address} symbol={t.symbol} size={16} /><b>{t.symbol}</b>{tickPrice(t.priceUsd)}</a>)}
              </span>
            ))}
          </div>
        </div>
        <span className="nx-foot-meta"><span className={`sh-state ${state}`}><i aria-hidden="true" />{stateText}</span>{status.block !== null && <>Block {status.block.toLocaleString("en-US")}{status.lagSeconds !== null ? ` · ${ageText(status.lagSeconds)}` : ""}</>}<a href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">@hylqfi</a></span>
      </footer>
    </div>
  );
}
