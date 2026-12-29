"use client";
import { useEffect, useState } from "react";
import { info } from "@/lib/perps/hl";
import { setMid, usd } from "@/lib/perps/store";

interface Level { px: number; sz: number }

/** Live order book. It also feeds the mid price to the ticket. */
export function PerpBook({ coin, szDecimals, bids: b0, asks: a0 }: { coin: string; szDecimals: number; bids: Level[]; asks: Level[] }) {
  const [bids, setBids] = useState(b0), [asks, setAsks] = useState(a0);
  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const b = await info.l2Book({ coin, nSigFigs: 5 });
        if (stop || !b) return;
        const side = (l: { px: string; sz: string }[]) => l.slice(0, 10).map((x) => ({ px: Number(x.px), sz: Number(x.sz) }));
        const nb = side(b.levels[0]), na = side(b.levels[1]);
        setBids(nb); setAsks(na);
        if (nb[0] && na[0]) setMid(coin, (nb[0].px + na[0].px) / 2);
      } catch { /* keep the last book */ }
    }
    load();
    const id = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 2000);
    return () => { stop = true; window.clearInterval(id); };
  }, [coin]);
  const top = Math.max(1e-12, ...bids.map((l) => l.sz), ...asks.map((l) => l.sz));
  const row = (l: Level, side: "bid" | "ask") => (
    <li key={side + l.px} className={side}><i style={{ width: `${Math.max(2, (l.sz / top) * 100)}%` }} aria-hidden="true" /><span>{usd(l.px)}</span><span>{l.sz.toLocaleString("en-US", { maximumFractionDigits: szDecimals })}</span></li>
  );
  const mid = bids[0] && asks[0] ? (bids[0].px + asks[0].px) / 2 : null;
  const spread = bids[0] && asks[0] && mid ? (asks[0].px - bids[0].px) / mid : null;
  return (
    <section className="nx-card pz-card pp-book" aria-label="Order book">
      <h2>Order book</h2>
      <div className="pp-book-head"><span>Price</span><span>Size ({coin})</span></div>
      <ul>{[...asks].reverse().map((l) => row(l, "ask"))}</ul>
      <div className="pp-mid">{mid ? usd(mid) : "–"}{spread !== null && <em>Spread {(spread * 100).toLocaleString("en-US", { maximumFractionDigits: 3 })}%</em>}</div>
      <ul>{bids.map((l) => row(l, "bid"))}</ul>
    </section>
  );
}
