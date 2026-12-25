import { notFound } from "next/navigation";
import { HourChart } from "@/components/terminal/HourChart";
import { PerpTicket } from "@/components/terminal/PerpTicket";
import { Tile } from "@/components/terminal/parts";
import { getPerp } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";

const usd = (v: number | null, compact = false) => v === null ? "–" : "$" + v.toLocaleString("en-US", compact ? { notation: "compact", maximumFractionDigits: 2 } : { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
const pct = (v: number | null, d = 2) => v === null ? "–" : (v > 0 ? "+" : "") + (v * 100).toLocaleString("en-US", { maximumFractionDigits: d }) + "%";

export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }) {
  return { title: `${decodeURIComponent((await params).coin).slice(0, 16).toUpperCase()} perp (testnet) · HYLQ Terminal` };
}

export default async function PerpPage({ params }: { params: Promise<{ coin: string }> }) {
  const coin = decodeURIComponent((await params).coin);
  if (!/^[A-Za-z0-9:@._-]{1,24}$/.test(coin)) notFound();
  const d = await getPerp(coin);
  if (!d) notFound();
  const { market: m, bids, asks, candles, onChain } = d;
  const ch = m.mark !== null && m.prevDay ? m.mark / m.prevDay - 1 : null;
  const top = Math.max(1e-12, ...bids.map((l) => l.sz), ...asks.map((l) => l.sz));
  const row = (l: { px: number; sz: number }, side: "bid" | "ask") => (
    <li key={side + l.px} className={side}><i style={{ width: `${Math.max(2, (l.sz / top) * 100)}%` }} aria-hidden="true" /><span>{usd(l.px)}</span><span>{l.sz.toLocaleString("en-US", { maximumFractionDigits: m.szDecimals })}</span></li>
  );
  return (
    <>
      <p className="t-crumb"><a href="/terminal/perps">Perps</a> / {m.name}-USD</p>
      <div className="t-tiles nx-bar">
        <Tile label="Mark price" value={`${usd(m.mark)}`} note={`Oracle ${usd(m.oracle)}`} />
        <Tile label="Funding, 1h" value={`${pct(m.funding, 4)}`} note={`${m.funding !== null ? pct(m.funding * 24 * 365, 1) + " a year at this rate" : "No rate"}`} />
        <Tile label="Open interest" value={`${usd(m.openInterestUsd, true)}`} note={`Volume 24h ${usd(m.volumeUsd24h, true)}`} />
        <Tile label="Max leverage" value={`${m.maxLeverage}x`} note={`${m.isolatedOnly ? "Isolated margin only" : "Set by Hyperliquid"}`} />
      </div>
      <div className="nx-split">
        <div className="nx-main">
          <section className="nx-card nx-chartcard">
            <div className="nx-pairhead"><h1>{m.name}-USD <span className="t-badge">Testnet</span></h1><div className="nx-px"><b>{usd(m.mark)}</b><span className={ch !== null && ch < 0 ? "pp-down" : "pp-up"}>{pct(ch)}</span></div></div>
            {candles.length > 1 ? <HourChart points={candles} kind="line" format="usd" label={`${m.name} price in USD, hourly`} /> : <p className="t-empty">No hourly prices for this market yet.</p>}
          </section>
          <section className="nx-card pp-chain">
            <h2>Read on Elysium</h2>
            <p>The same market, read by a call to the EL1Read precompiles on Elysium testnet. This is the price a HYLQ contract sees.</p>
            {onChain ? (
              <dl className="pp-facts">
                <div><dt>Mark</dt><dd>{usd(onChain.mark)}</dd></div>
                <div><dt>Oracle</dt><dd>{usd(onChain.oracle)}</dd></div>
                <div><dt>Best bid / ask</dt><dd>{usd(onChain.bid)} / {usd(onChain.ask)}</dd></div>
                <div><dt>Perp index</dt><dd>{onChain.perp}</dd></div>
              </dl>
            ) : <p className="t-dim">The Elysium testnet RPC did not answer this read just now.</p>}
          </section>
        </div>
        <aside className="nx-aside">
          {m.mark !== null && <PerpTicket name={m.name} mark={m.mark} maxLeverage={m.maxLeverage} szDecimals={m.szDecimals} />}
          <section className="nx-card pp-book" aria-label="Order book">
            <h2>Order book</h2>
            <div className="pp-book-head"><span>Price</span><span>Size ({m.name})</span></div>
            <ul>{[...asks].reverse().map((l) => row(l, "ask"))}</ul>
            <div className="pp-mid">{usd(m.mid ?? m.mark)}</div>
            <ul>{bids.map((l) => row(l, "bid"))}</ul>
          </section>
        </aside>
      </div>
    </>
  );
}
