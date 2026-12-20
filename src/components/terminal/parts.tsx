import type { PoolRow, TokenRef } from "@/lib/terminal/data";
import { TokenIcon } from "./TokenIcon";
import { ago, feeLabel, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";

/** Symbols come from token contracts and anyone can copy a known one, so the address always rides along. */
export function TokenName({ token }: { token: TokenRef }) {
  const reference = REFERENCE_TOKENS.has(token.address);
  return (
    <span className="t-token">
      <TokenIcon address={token.address} symbol={token.symbol} />
      <span className="t-sym">{token.symbol || "Unknown"}</span>
      {reference ? <span className="t-badge" title="Reference token used for pricing">ref</span>
        : <span className="t-addr">{short(token.address, 6, 4)}</span>}
    </span>
  );
}

export function PairName({ pool }: { pool: Pick<PoolRow, "token0" | "token1"> }) {
  return <span className="t-pair"><TokenName token={pool.token0} /><span className="t-slash">/</span><TokenName token={pool.token1} /></span>;
}

export function PoolTable({ rows, empty }: { rows: PoolRow[]; empty: string }) {
  if (!rows.length) return <p className="t-empty">{empty}</p>;
  return (
    <div className="t-table-wrap">
      <table className="t-table">
        <thead>
          <tr><th scope="col">Pool</th><th scope="col">Fee</th><th scope="col" className="r">TVL (reference side)</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">Swaps 24h</th><th scope="col" className="r">Created</th></tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.poolId}>
              <td><a className="t-rowlink" href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a><span className={`t-badge ${p.protocol}`}>{p.protocol}</span>{p.hooks !== ZERO_ADDRESS && <span className="t-badge hook" title={`Hook ${p.hooks}`}>hook</span>}</td>
              <td>{feeLabel(p.fee)}</td>
              <td className="r">{usd(p.tvlRefUsd)}</td>
              <td className="r">{usd(p.volumeUsd24h)}</td>
              <td className="r">{p.swaps24h.toLocaleString("en-US")}</td>
              <td className="r">{ago(p.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Link tabs: each option is a plain link, so the choice lives in the address and survives a reload. */
export function Tabs({ label, items, current }: { label: string; items: { key: string; label: string; href: string }[]; current: string }) {
  return (
    <div className="t-tabs" role="group" aria-label={label}>
      {items.map((i) => <a key={i.key} href={i.href} aria-current={i.key === current ? "true" : undefined}>{i.label}</a>)}
    </div>
  );
}

export function Pager({ base, page, hasMore }: { base: string; page: number; hasMore: boolean }) {
  const href = (p: number) => `${base}${base.includes("?") ? "&" : "?"}page=${p}`;
  if (page <= 1 && !hasMore) return null;
  return (
    <nav className="t-pager" aria-label="Pages">
      {page > 1 ? <a href={href(page - 1)}>Previous</a> : <span aria-disabled="true">Previous</span>}
      <span>Page {page}</span>
      {hasMore ? <a href={href(page + 1)}>Next</a> : <span aria-disabled="true">Next</span>}
    </nav>
  );
}

export function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="t-tile"><div className="t-tile-label">{label}</div><div className="t-tile-value">{value}</div>{note && <div className="t-tile-note">{note}</div>}</div>;
}
