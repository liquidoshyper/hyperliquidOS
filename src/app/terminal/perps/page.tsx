import { PerpPositions } from "@/components/perps/PerpPositions";
import { PerpsAccountBar } from "@/components/perps/PerpsAccountBar";
import { PerpsHero } from "@/components/perps/PerpsNav";
import { listPerpMarkets } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perps · HYLQ Terminal" };

const usd = (v: number | null, compact = false) => v === null ? "–" : "$" + v.toLocaleString("en-US", compact ? { notation: "compact", maximumFractionDigits: 2 } : { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
const pct = (v: number | null, d = 2) => v === null ? "–" : (v > 0 ? "+" : "") + (v * 100).toLocaleString("en-US", { maximumFractionDigits: d }) + "%";

export default async function PerpsPage() {
  const all = await listPerpMarkets();
  const rows = (all ?? []).sort((a, b) => b.volumeUsd24h - a.volumeUsd24h).slice(0, 60);
  const vol = (all ?? []).reduce((s, m) => s + m.volumeUsd24h, 0), oi = (all ?? []).reduce((s, m) => s + (m.openInterestUsd ?? 0), 0);
  const top = rows.slice(0, 4);
  return (
    <div className="pz">
      <PerpsHero active="markets" title={<>Perps <span className="t-badge">Preview</span></>} line="Trade Hyperliquid's order book from your own wallet.">
        <PerpsAccountBar />
      </PerpsHero>
      <div className="pz-tops">
        {top.map((m) => {
          const ch = m.mark !== null && m.prevDay ? m.mark / m.prevDay - 1 : null;
          return (
            <a key={m.name} className="pz-top" href={`/terminal/perps/${encodeURIComponent(m.name)}`}>
              <span>{m.name}<em>-USD</em></span><b>{usd(m.mark)}</b><i className={ch !== null && ch < 0 ? "pp-down" : "pp-up"}>{pct(ch)}</i>
            </a>
          );
        })}
      </div>
      <PerpPositions />
      <section className="nx-card pz-card pz-markets">
        <div className="pz-markets-head"><h2>Markets</h2><span>{(all ?? []).length} markets · {usd(vol, true)} volume 24h · {usd(oi, true)} open interest</span></div>
        <div className="t-table-wrap">
          <table className="t-table">
            <thead><tr><th scope="col">Market</th><th scope="col" className="r">Price</th><th scope="col" className="r">24h</th><th scope="col" className="r">Funding, 1h</th><th scope="col" className="r">Open interest</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">Max</th><th scope="col" className="r"><span className="sr-only">Trade</span></th></tr></thead>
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
                    <td className="r"><a className="t-trade" href={`/terminal/perps/${encodeURIComponent(m.name)}`}>Trade</a></td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={8}>Hyperliquid did not answer. Reload in a moment.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
