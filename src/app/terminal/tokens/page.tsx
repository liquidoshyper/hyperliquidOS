import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { BarCell, maxOf, Pager, Tabs, TokenName } from "@/components/terminal/parts";
import { listTokens, type TokenSort } from "@/lib/terminal/data";
import { usd } from "@/lib/terminal/format";

export const dynamic = "force-dynamic";

export default async function TokensPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const SORTS: { key: TokenSort; label: string; lead: string }[] = [
    { key: "tvl", label: "Largest", lead: "Ranked by the reference-side value of the pools each token trades in." },
    { key: "volume", label: "Volume 24h", lead: "Ranked by traded value over the last 24 hours." },
    { key: "trending", label: "Trending", lead: "Ranked by the number of swaps over the last 24 hours." },
    { key: "new", label: "New", lead: "Tokens of the most recently created pools." },
  ];
  const pick = SORTS.find((s) => s.key === one(sp.sort)) ?? SORTS[0];
  const sort = pick.key;
  const page = Math.max(1, Math.min(400, parseInt(one(sp.page), 10) || 1));
  const { rows, hasMore } = await listTokens({ sort, page });
  const maxTvl = maxOf(rows.map((t) => t.tvlRefUsd)), maxVol = maxOf(rows.map((t) => t.volumeUsd24h));
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Tokens</h1><AutoRefresh /></div>
      <p className="t-lead">{pick.lead}</p>
      <Tabs label="Rank tokens by" current={sort} items={SORTS.map((x) => ({ key: x.key, label: x.label, href: x.key === "tvl" ? "/terminal/tokens" : `/terminal/tokens?sort=${x.key}` }))} />
      {rows.length === 0 ? <p className="t-empty">This ranking fills in once chain history is fully indexed. The New tab lists tokens already.</p> : (
        <div className="t-table-wrap"><table className="t-table ranked">
          <thead><tr><th scope="col" className="t-rank">#</th><th scope="col">Token</th><th scope="col" className="r">Price</th><th scope="col" className="r">Pool TVL (reference side)</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">{sort === "trending" ? "Swaps 24h" : "Pools"}</th><th scope="col" className="r" aria-label="Trade" /></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={t.address} style={{ "--i": Math.min(i, 14) } as React.CSSProperties}>
                <td className="t-rank">{(page - 1) * 25 + i + 1}</td>
                <td><a className="t-rowlink" href={`/terminal/pools?token=${t.address}`}><TokenName token={t} /></a></td>
                <td className="r">{usd(t.priceUsd, { compact: false })}</td>
                <BarCell value={t.tvlRefUsd} max={maxTvl}>{usd(t.tvlRefUsd)}</BarCell>
                <BarCell value={t.volumeUsd24h} max={maxVol}>{usd(t.volumeUsd24h)}</BarCell>
                <td className="r">{(sort === "trending" ? t.swaps24h ?? 0 : t.pools).toLocaleString("en-US")}</td>
                <td className="r"><a className="t-trade" href={`/terminal/tokens/${t.address}/trade?to=add`}>Add liquidity</a></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <Pager base={sort === "tvl" ? "/terminal/tokens" : `/terminal/tokens?sort=${sort}`} page={page} hasMore={hasMore} />
    </>
  );
}
