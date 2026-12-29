import { notFound } from "next/navigation";
import { PerpBook } from "@/components/perps/PerpBook";
import { PerpPositions } from "@/components/perps/PerpPositions";
import { PerpTicket } from "@/components/perps/PerpTicket";
import { PerpsHero } from "@/components/perps/PerpsNav";
import { PerpChart } from "@/components/terminal/PerpChart";
import { getPerp } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";

const usd = (v: number | null, compact = false) => v === null ? "–" : "$" + v.toLocaleString("en-US", compact ? { notation: "compact", maximumFractionDigits: 2 } : { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
const pct = (v: number | null, d = 2) => v === null ? "–" : (v > 0 ? "+" : "") + (v * 100).toLocaleString("en-US", { maximumFractionDigits: d }) + "%";

export async function generateMetadata({ params }: { params: Promise<{ coin: string }> }) {
  return { title: `${decodeURIComponent((await params).coin).slice(0, 16).toUpperCase()} perp · HYLQ Terminal` };
}

export default async function PerpPage({ params }: { params: Promise<{ coin: string }> }) {
  const coin = decodeURIComponent((await params).coin);
  if (!/^[A-Za-z0-9:@._-]{1,24}$/.test(coin)) notFound();
  const d = await getPerp(coin);
  if (!d) notFound();
  const { market: m, bids, asks } = d;
  const ch = m.mark !== null && m.prevDay ? m.mark / m.prevDay - 1 : null;
  return (
    <div className="pz">
      <PerpsHero active="market" title={<>{m.name}<em>-USD</em></>}>
        <dl className="pz-stats">
          <div><dt>Price</dt><dd className="pz-price">{usd(m.mark)}<small className={ch !== null && ch < 0 ? "pp-down" : "pp-up"}>{pct(ch)}</small></dd></div>
          <div><dt>Oracle</dt><dd>{usd(m.oracle)}</dd></div>
          <div><dt>Funding, 1h</dt><dd>{pct(m.funding, 4)}</dd></div>
          <div><dt>Open interest</dt><dd>{usd(m.openInterestUsd, true)}</dd></div>
          <div><dt>Volume 24h</dt><dd>{usd(m.volumeUsd24h, true)}</dd></div>
          <div><dt>Max leverage</dt><dd>{m.maxLeverage}x</dd></div>
        </dl>
      </PerpsHero>
      <div className="nx-split pp-split">
        <div className="nx-main">
          <section className="nx-card pz-card nx-chartcard pz-chart"><PerpChart coin={m.name} szDecimals={m.szDecimals} /></section>
          <PerpPositions />
        </div>
        <aside className="nx-aside">
          {m.mark !== null && <PerpTicket name={m.name} index={m.index} mark={m.mark} maxLeverage={m.maxLeverage} szDecimals={m.szDecimals} isolatedOnly={m.isolatedOnly} />}
          <PerpBook coin={m.name} szDecimals={m.szDecimals} bids={bids} asks={asks} />
        </aside>
      </div>
    </div>
  );
}
