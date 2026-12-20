import type { Metadata } from "next";
import { SiteNav } from "@/components/SiteNav";
import { StatusBar } from "@/components/terminal/parts";
import { getStatus } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "HYLQ Terminal — Uniswap v4 pools on Elysium",
  description: "Pool analytics for Uniswap v4 on Elysium, read from the chain by HYLQ's own indexer.",
};

const NAV = [
  { href: "/terminal", label: "Markets" },
  { href: "/terminal/pools", label: "Pools" },
  { href: "/terminal/tokens", label: "Tokens" },
  { href: "/terminal/methodology", label: "Methodology" },
];

export default async function TerminalLayout({ children }: { children: React.ReactNode }) {
  const status = await getStatus().catch(() => ({ ready: false, block: null, blockTime: null, lagSeconds: null, statsReady: false }));
  return (
    <div className="app">
      <SiteNav app />
      <div className="t-top">
        <nav className="t-nav" aria-label="Terminal">
          <span className="t-brand">Terminal <span className="t-badge">preview</span></span>
          {NAV.map((n) => <a key={n.href} href={n.href}>{n.label}</a>)}
        </nav>
        <form className="t-search" action="/terminal/pools" method="get" role="search">
          <label className="sr" htmlFor="t-q">Search by token symbol, token address or pool id</label>
          <input id="t-q" name="q" type="search" placeholder="Symbol, token address or pool id" maxLength={80} autoComplete="off" />
          <button type="submit">Search</button>
        </form>
      </div>
      <StatusBar status={status} />
      <main className="t-main">{children}</main>
    </div>
  );
}
