import { Pager, TokenName } from "@/components/terminal/parts";
import { listTokens, type TokenSort } from "@/lib/terminal/data";
import { usd } from "@/lib/terminal/format";

export const dynamic = "force-dynamic";

export default async function TokensPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const sort: TokenSort = one(sp.sort) === "volume" ? "volume" : "tvl";
  const page = Math.max(1, Math.min(400, parseInt(one(sp.page), 10) || 1));
  const { rows, hasMore } = await listTokens({ sort, page });
  return (
    <>
      <h1 className="t-h1">Tokens</h1>
      <p className="t-lead">Ranked by the reference-side value of the pools each token trades in.</p>
      <div className="t-tabs" role="group" aria-label="Sort tokens">
        <a href="/terminal/tokens" aria-current={sort === "tvl" ? "true" : undefined}>Pool TVL</a>
        <a href="/terminal/tokens?sort=volume" aria-current={sort === "volume" ? "true" : undefined}>Volume 24h</a>
      </div>
      {rows.length === 0 ? <p className="t-empty">Token totals appear once chain history is fully indexed.</p> : (
        <div className="t-table-wrap"><table className="t-table">
          <thead><tr><th scope="col">Token</th><th scope="col" className="r">Price</th><th scope="col" className="r">Pool TVL (reference side)</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">Pools</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.address}>
                <td><a className="t-rowlink" href={`/terminal/pools?token=${t.address}`}><TokenName token={t} /></a></td>
                <td className="r">{usd(t.priceUsd, { compact: false })}</td>
                <td className="r">{usd(t.tvlRefUsd)}</td>
                <td className="r">{usd(t.volumeUsd24h)}</td>
                <td className="r">{t.pools.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <Pager base={sort === "volume" ? "/terminal/tokens?sort=volume" : "/terminal/tokens"} page={page} hasMore={hasMore} />
    </>
  );
}
