"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { Status } from "@/lib/terminal/data";
import { ConnectWallet } from "./ConnectWallet";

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

const NAV = [
  { href: "/terminal", label: "Markets", icon: I.markets },
  { href: "/terminal/pools", label: "Pools", icon: I.pools },
  { href: "/terminal/tokens", label: "Tokens", icon: I.tokens },
  { href: "/terminal/positions", label: "Portfolio", icon: I.positions },
  { href: "/terminal/optimizer", label: "Optimizer", icon: I.opt },
  { href: "/terminal/vaults", label: "Vaults", icon: I.lock },
  { href: "/terminal/rewards", label: "Rewards", icon: I.reward },
  { href: "/terminal/airdrop", label: "Airdrop", icon: I.reward },
  { href: "/terminal/intelligence", label: "Intelligence", icon: I.intel },
  { href: "/terminal/lab", label: "Lab (testnet)", icon: I.intel },
  { href: "/terminal/api", label: "API", icon: I.api },
  { href: "/terminal/methodology", label: "Methodology", icon: I.method },
];

function ageText(s: number | null) {
  if (s === null) return "";
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129_600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

export function Shell({ status, children }: { status: Status; children: React.ReactNode }) {
  const path = usePathname() ?? "/terminal";
  const active = [...NAV].reverse().find((n) => path === n.href || path.startsWith(n.href + "/")) ?? NAV[0];
  const lag = status.lagSeconds ?? Infinity;
  const state = !status.ready ? "wait" : lag < 120 ? "ok" : lag < 3600 ? "warn" : "sync";
  const stateText = { wait: "Starting", ok: "Live", warn: "Delayed", sync: "Syncing history" }[state];
  const [min, setMin] = useState(false);
  useEffect(() => { try { if (localStorage.getItem("hylq.side") === "min") setMin(true); } catch {} }, []);
  const toggle = () => setMin((v) => { try { localStorage.setItem("hylq.side", v ? "full" : "min"); } catch {} return !v; });
  return (
    <div className={min ? "sh sh-min" : "sh"}>
      <aside className="sh-side">
        <a href="/" className="sh-brand"><img src="/hylq-mark.png" alt="" width={24} height={25} /><span>HYLQ</span><em>Terminal</em></a>
        <form className="sh-jump" action="/terminal/pools" method="get" role="search">
          <label className="sr" htmlFor="sh-q">Search by token symbol, token address or pool id</label>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
          <input id="sh-q" name="q" type="search" placeholder="Symbol, address, pool id" maxLength={80} autoComplete="off" />
        </form>
        <span className="sh-wallet-m"><ConnectWallet compact /></span>
        <nav className="sh-nav" aria-label="Terminal">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} title={n.label} aria-current={n === active ? "page" : undefined}><Icon d={n.icon} />{n.label}</a>
          ))}
        </nav>
        <div className="sh-card">
          <div className="sh-card-top"><span>Indexed to block</span><span className={`sh-state ${state}`}><i aria-hidden="true" />{stateText}</span></div>
          <b>{status.block !== null ? status.block.toLocaleString("en-US") : "–"}</b>
          <div className="sh-card-note">{status.blockTime ? `Data as of ${ageText(status.lagSeconds)}` : "Waiting for the indexer"}</div>
        </div>
      </aside>
      <div className="sh-body">
        <header className="sh-top">
          <button type="button" className="sh-toggle" onClick={toggle} aria-pressed={min} aria-label={min ? "Show the side menu" : "Hide the side menu"} title={min ? "Show menu" : "Hide menu"}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.500 3h11v10h-11zM6 3v10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /><path d={min ? "M9 6.500 10.800 8 9 9.500" : "M11 6.500 9.200 8 11 9.500"} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <div className="sh-crumb"><a href="/terminal">Terminal</a><span>/</span><strong>{active.label}</strong></div>
          <span className={`sh-pill ${state}`} role="status"><i aria-hidden="true" />{stateText}{status.ready && status.lagSeconds !== null ? ` · updated ${ageText(status.lagSeconds)}` : ""}</span>
          <span className="sh-wallet"><ConnectWallet compact /></span>
          <a className="sh-x" href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">@hylqfi</a>
        </header>
        {status.ready && !status.statsReady && <div className="sh-banner" role="status">The indexer is still reading Elysium&apos;s history. TVL and volume appear once it reaches the newest block.</div>}
        <main className="t-main">{children}</main>
      </div>
    </div>
  );
}
