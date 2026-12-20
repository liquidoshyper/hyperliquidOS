import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { HourChart } from "@/components/terminal/HourChart";
import { PoolTable, Tabs, Tile } from "@/components/terminal/parts";
import { getActivity, getOverview, getStatus, listPools } from "@/lib/terminal/data";
import { usd } from "@/lib/terminal/format";

export const dynamic = "force-dynamic";

export default async function MarketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).protocol;
  const pv = Array.isArray(raw) ? raw[0] : raw;
  const protocol = pv === "v3" || pv === "v4" ? pv : undefined;
  const more = (sort: string) => `/terminal/pools?${new URLSearchParams({ sort, ...(protocol ? { protocol } : {}) })}`;
  const status = await getStatus();
  if (!status.ready) return <><h1 className="t-h1">Markets</h1><p className="t-empty">The indexer has not written any data yet. Check back shortly.</p></>;
  const [o, activity, byTvl, byVolume, trending, newest] = await Promise.all([
    getOverview(), getActivity(), listPools({ sort: "tvl", protocol, pageSize: 8 }), listPools({ sort: "volume", protocol, pageSize: 8 }),
    listPools({ sort: "trending", protocol, pageSize: 8 }), listPools({ sort: "new", protocol, pageSize: 8 }),
  ]);
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Markets</h1><AutoRefresh /></div>
      <p className="t-lead">Uniswap v4 and v3 on Elysium, read from the chain by HYLQ&apos;s own indexer.</p>
      <div className="t-tiles five">
        <Tile label="TVL, reference side" value={usd(o.tvlRefUsd)} note="USDC, HYPE and WHYPE held in pools" />
        <Tile label="Volume, 24h" value={usd(o.volumeUsd24h)} note="At current prices" />
        <Tile label="Swaps, 24h" value={o.swaps24h.toLocaleString("en-US")} note="Per hour, last 24 hours with trades" spark={activity.slice(-24).map((a) => a.swaps)} />
        <Tile label="Pools" value={o.pools.toLocaleString("en-US")} note={`${o.tokens.toLocaleString("en-US")} tokens`} />
        <Tile label="HYPE" value={usd(o.hypeUsd, { compact: false })} note="From the deepest hook-free HYPE/USDC pool" />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Swaps per hour</h2><span className="t-muted">All pools, last {activity.length} hours with trades</span></div>
        <HourChart points={activity.map((a) => ({ t: a.hour, v: a.swaps }))} kind="columns" format="number" label="Swaps per hour across all pools" />
      </section>
      <div className="t-tabrow" style={{ marginTop: 28 }}>
        <Tabs label="Protocol" current={protocol ?? ""} items={[{ key: "", label: "All pools", href: "/terminal" }, { key: "v4", label: "Uniswap v4", href: "/terminal?protocol=v4" }, { key: "v3", label: "Uniswap v3", href: "/terminal?protocol=v3" }]} />
      </div>
      <section className="t-section"><div className="t-section-head"><h2>New</h2><a href={more("new")}>All new pools</a></div><PoolTable rows={newest.rows} empty="No pools yet." /></section>
      <section className="t-section"><div className="t-section-head"><h2>Trending</h2><a href={more("trending")}>All trending</a></div><PoolTable rows={trending.rows} empty="No swaps in the last 24 hours yet." /></section>
      <section className="t-section"><div className="t-section-head"><h2>Largest</h2><a href={more("tvl")}>All by TVL</a></div><PoolTable rows={byTvl.rows} empty="No pools with value on the reference side yet." /></section>
      <section className="t-section"><div className="t-section-head"><h2>Most volume, 24h</h2><a href={more("volume")}>All by volume</a></div><PoolTable rows={byVolume.rows} empty="No swaps in the last 24 hours yet." /></section>
    </>
  );
}
