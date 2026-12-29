import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { Pager, PoolTable, Tabs, Tile } from "@/components/terminal/parts";
import { getOverview, getToken, listPools, type PoolSort } from "@/lib/terminal/data";
import { usd } from "@/lib/terminal/format";
import { HYLQ_POOL } from "@/lib/terminal/tokenomics";

export const dynamic = "force-dynamic";

const SORTS: { key: PoolSort; label: string; lead: string }[] = [
  { key: "tvl", label: "Largest", lead: "Ranked by the value held on the reference side (USDC, HYPE, WHYPE)." },
  { key: "volume", label: "Volume 24h", lead: "Ranked by traded value over the last 24 hours." },
  { key: "trending", label: "Trending", lead: "Ranked by the number of swaps over the last 24 hours." },
  { key: "new", label: "New", lead: "Most recently created first." },
];
const PROTOCOLS = [{ key: "", label: "All" }, { key: "v4", label: "Uniswap v4" }, { key: "v3", label: "Uniswap v3" }];

export default async function PoolsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const sort = (SORTS.find((s) => s.key === one(sp.sort)) ?? SORTS[0]);
  const protocol = one(sp.protocol) === "v3" ? "v3" : one(sp.protocol) === "v4" ? "v4" : "";
  const q = one(sp.q).trim().slice(0, 80);
  const token = one(sp.token).trim().toLowerCase();
  const page = Math.max(1, Math.min(400, parseInt(one(sp.page), 10) || 1));
  // The HYLQ/KNTQ pool stays on top of the first page of every ranking.
  const pin = !q && !token && page === 1 && protocol !== "v3";
  const [{ rows: ranked, hasMore }, tokenInfo, o, pinned] = await Promise.all([listPools({ sort: sort.key, protocol: protocol || undefined, q, token, page }), token ? getToken(token) : null, getOverview().catch(() => null), pin ? listPools({ q: HYLQ_POOL, pageSize: 1 }).then((r) => r.rows[0] ?? null).catch(() => null) : null]);
  const rows = pinned ? ranked.filter((r) => r.poolId !== pinned.poolId) : ranked;
  const qs = (s: string, pr: string) => `/terminal/pools?${new URLSearchParams({ sort: s, ...(pr ? { protocol: pr } : {}), ...(q ? { q } : {}), ...(token ? { token } : {}) })}`;
  return (
    <>
      {o && (
        <div className="t-tiles nx-bar">
          <Tile label="TVL" value={usd(o.tvlRefUsd)} note="Reference side of all pools" />
          <Tile label="Volume, 24h" value={usd(o.volumeUsd24h)} note={`${o.swaps24h.toLocaleString("en-US")} swaps`} />
          <Tile label="LP fees, 24h" value={usd(o.feesUsd24h)} note="Paid to liquidity providers" />
          <Tile label="Pools" value={o.pools.toLocaleString("en-US")} note={`${o.tokens.toLocaleString("en-US")} tokens`} />
        </div>
      )}
      <div className="t-headrow"><h1 className="t-h1 nx-explore">Explore</h1><AutoRefresh /></div>
      {q && <p className="t-lead">Results for &ldquo;{q}&rdquo;. <a href="/terminal/pools">Clear</a></p>}
      {token && <p className="t-lead">Pools trading {tokenInfo?.symbol || "this token"} <span className="t-addr">{token}</span>. <a href="/terminal/pools">Clear</a></p>}
      {!q && !token && <p className="t-lead">{sort.lead}</p>}
      <div className="t-tabrow">
        <Tabs label="Rank pools by" current={sort.key} items={SORTS.map((s) => ({ key: s.key, label: s.label, href: qs(s.key, protocol) }))} />
        <Tabs label="Protocol" current={protocol} items={PROTOCOLS.map((p) => ({ key: p.key, label: p.label, href: qs(sort.key, p.key) }))} />
      </div>
      <PoolTable rows={rows} pinned={pinned ?? undefined} start={(page - 1) * 25 + 1} empty={q || token ? "No pools match. Search takes a token symbol, a token address, or a pool id." : sort.key === "new" ? "No pools yet." : "This ranking fills in once chain history is fully indexed. New pools are listed already."} />
      <Pager base={qs(sort.key, protocol)} page={page} hasMore={hasMore} />
    </>
  );
}
