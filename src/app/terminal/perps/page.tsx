import { Tile } from "@/components/terminal/parts";
import { listPerpMarkets } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perps (testnet) · HYLQ Terminal" };

const usd = (v: number | null, compact = false) => v === null ? "–" : "$" + v.toLocaleString("en-US", compact ? { notation: "compact", maximumFractionDigits: 2 } : { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
const pct = (v: number | null, d = 2) => v === null ? "–" : (v > 0 ? "+" : "") + (v * 100).toLocaleString("en-US", { maximumFractionDigits: d }) + "%";

export default async function PerpsPage() {
  const all = await listPerpMarkets();
  const rows = (all ?? []).sort((a, b) => b.volumeUsd24h - a.volumeUsd24h).slice(0, 60);
  const vol = (all ?? []).reduce((s, m) => s + m.volumeUsd24h, 0), oi = (all ?? []).reduce((s, m) => s + (m.openInterestUsd ?? 0), 0);
  return (
    <>
      <div className="t-head"><h1>Perps <span className="t-badge">Testnet</span></h1></div>
      <p className="t-lede">Hyperliquid perpetual markets, as a preview of perps inside HYLQ. Prices here are Hyperliquid testnet prices, not real markets. Orders will go from a contract on Elysium to Hyperliquid&apos;s order book once the precompiles are on mainnet.</p>
      <a className="pv-banner" href="/terminal/perps/private"><b>Private trading account</b><span>Trade from an account that nothing on chain ties to your main wallet, paid for through the Nimbus pool on Elysium.</span><i>See how</i></a>
      <div className="t-tiles nx-bar">
        <Tile label="Markets" value={`${(all ?? []).length}`} note={`Hyperliquid testnet`} />
        <Tile label="Volume, 24h" value={`${usd(vol, true)}`} note={`Testnet`} />
        <Tile label="Open interest" value={`${usd(oi, true)}`} note={`Testnet`} />
        <Tile label="Highest leverage" value={`${Math.max(0, ...(all ?? []).map((m) => m.maxLeverage))}x`} note={`Set by Hyperliquid per market`} />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Markets</h2><span className="t-dim">By 24 hour volume</span></div>
        <div className="t-table-wrap">
          <table className="t-table">
            <thead><tr><th scope="col">Market</th><th scope="col" className="r">Mark price</th><th scope="col" className="r">24h</th><th scope="col" className="r">Funding, 1h</th><th scope="col" className="r">Open interest</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">Max leverage</th><th scope="col" className="r"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {rows.map((m) => {
                const ch = m.mark !== null && m.prevDay ? m.mark / m.prevDay - 1 : null;
                return (
                  <tr key={m.name}>
                    <td><a className="pp-name" href={`/terminal/perps/${encodeURIComponent(m.name)}`}><b>{m.name}</b><em>-USD</em></a></td>
                    <td className="r">{usd(m.mark)}</td>
                    <td className={`r ${ch !== null && ch < 0 ? "pp-down" : "pp-up"}`}>{pct(ch)}</td>
                    <td className="r">{pct(m.funding, 4)}</td>
                    <td className="r">{usd(m.openInterestUsd, true)}</td>
                    <td className="r">{usd(m.volumeUsd24h, true)}</td>
                    <td className="r">{m.maxLeverage}x</td>
                    <td className="r"><a className="t-trade" href={`/terminal/perps/${encodeURIComponent(m.name)}`}>Open</a></td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={8}>Hyperliquid testnet did not answer. Reload in a moment.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
