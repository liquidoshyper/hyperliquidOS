import { HourChart } from "@/components/terminal/HourChart";
import { PoolTable, Tile } from "@/components/terminal/parts";
import { getActivity, getOverview, getStatus, listPools } from "@/lib/terminal/data";
import { usd } from "@/lib/terminal/format";

export const dynamic = "force-dynamic";

export default async function MarketsPage() {
  const status = await getStatus();
  if (!status.ready) return <><h1 className="t-h1">Markets</h1><p className="t-empty">The indexer has not written any data yet. Check back shortly.</p></>;
  const [o, activity, byTvl, byVolume, newest] = await Promise.all([
    getOverview(), getActivity(), listPools({ sort: "tvl", pageSize: 10 }), listPools({ sort: "volume", pageSize: 10 }), listPools({ sort: "new", pageSize: 10 }),
  ]);
  return (
    <>
      <h1 className="t-h1">Markets</h1>
      <p className="t-lead">Uniswap v4 on Elysium, read from the chain by HYLQ&apos;s own indexer.</p>
      <div className="t-tiles five">
        <Tile label="TVL, reference side" value={usd(o.tvlRefUsd)} note="USDC, HYPE and WHYPE held in pools" />
        <Tile label="Volume, 24h" value={usd(o.volumeUsd24h)} note="At current prices" />
        <Tile label="Swaps, 24h" value={o.swaps24h.toLocaleString("en-US")} />
        <Tile label="Pools" value={o.pools.toLocaleString("en-US")} note={`${o.tokens.toLocaleString("en-US")} tokens`} />
        <Tile label="HYPE" value={usd(o.hypeUsd, { compact: false })} note="From the deepest hook-free HYPE/USDC pool" />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Swaps per hour</h2><span className="t-muted">All pools, last {activity.length} hours with trades</span></div>
        <HourChart points={activity.map((a) => ({ t: a.hour, v: a.swaps }))} kind="columns" format="number" label="Swaps per hour across all pools" />
      </section>
      <section className="t-section"><div className="t-section-head"><h2>Top pools by TVL</h2><a href="/terminal/pools">All pools</a></div><PoolTable rows={byTvl.rows} empty="No pools with value on the reference side yet." /></section>
      <section className="t-section"><div className="t-section-head"><h2>Top pools by 24h volume</h2><a href="/terminal/pools?sort=volume">All pools</a></div><PoolTable rows={byVolume.rows} empty="No swaps in the last 24 hours." /></section>
      <section className="t-section"><div className="t-section-head"><h2>Newest pools</h2><a href="/terminal/pools?sort=new">All pools</a></div><PoolTable rows={newest.rows} empty="No pools yet." /></section>
    </>
  );
}
