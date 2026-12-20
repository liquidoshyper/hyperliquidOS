import { Pager, PoolTable } from "@/components/terminal/parts";
import { getToken, listPools, type PoolSort } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";

const SORTS: { key: PoolSort; label: string }[] = [{ key: "tvl", label: "TVL" }, { key: "volume", label: "Volume 24h" }, { key: "new", label: "Newest" }];

export default async function PoolsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const sort = (SORTS.find((s) => s.key === one(sp.sort))?.key ?? "tvl") as PoolSort;
  const q = one(sp.q).trim().slice(0, 80);
  const token = one(sp.token).trim().toLowerCase();
  const page = Math.max(1, Math.min(400, parseInt(one(sp.page), 10) || 1));
  const [{ rows, hasMore }, tokenInfo] = await Promise.all([listPools({ sort, q, token, page }), token ? getToken(token) : null]);
  const qs = (s: PoolSort) => `/terminal/pools?${new URLSearchParams({ sort: s, ...(q ? { q } : {}), ...(token ? { token } : {}) })}`;
  return (
    <>
      <h1 className="t-h1">Pools</h1>
      {q && <p className="t-lead">Results for &ldquo;{q}&rdquo;. <a href="/terminal/pools">Clear</a></p>}
      {token && <p className="t-lead">Pools trading {tokenInfo?.symbol || "this token"} <span className="t-addr">{token}</span>. <a href="/terminal/pools">Clear</a></p>}
      <div className="t-tabs" role="group" aria-label="Sort pools">
        {SORTS.map((s) => <a key={s.key} href={qs(s.key)} aria-current={s.key === sort ? "true" : undefined}>{s.label}</a>)}
      </div>
      <PoolTable rows={rows} empty={q || token ? "No pools match. Search takes a token symbol, a token address, or a pool id." : "No pools yet."} />
      <Pager base={qs(sort)} page={page} hasMore={hasMore} />
    </>
  );
}
