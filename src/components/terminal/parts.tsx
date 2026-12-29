import type { PoolRow, TokenRef } from "@/lib/terminal/data";
import { TokenIcon } from "./TokenIcon";
import { apr, ago, feeLabel, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";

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

/** A right-aligned figure with a bar behind it showing its share of the largest value in the table. */
export function BarCell({ value, max, children }: { value: number | null; max: number; children: React.ReactNode }) {
  const pct = value !== null && max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <td className="r t-barcell">{pct > 0 && <span className="t-bar" aria-hidden="true" style={{ width: `${pct}%` }} />}<span className="t-barval">{children}</span></td>;
}

export const maxOf = (vs: (number | null)[]) => vs.reduce<number>((m, v) => (v !== null && v > m ? v : m), 0);

export function PoolTable({ rows: listed, empty, start = 1, pinned }: { rows: PoolRow[]; empty: string; start?: number; pinned?: PoolRow }) {
  const rows = pinned ? [pinned, ...listed] : listed, off = pinned ? 1 : 0;
  if (!rows.length) return <p className="t-empty">{empty}</p>;
  const maxTvl = maxOf(rows.map((p) => p.tvlRefUsd)), maxVol = maxOf(rows.map((p) => p.volumeUsd24h)), maxSwaps = maxOf(rows.map((p) => p.swaps24h));
  return (
    <div className="t-table-wrap">
      <table className="t-table ranked">
        <thead>
          <tr><th scope="col" className="t-rank">#</th><th scope="col">Pool</th><th scope="col">Fee</th><th scope="col" className="r">TVL (reference side)</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r" title="LP fees of the last 24 hours, annualised against the pool's liquidity">Fee APR</th><th scope="col" className="r">Swaps 24h</th><th scope="col" className="r">Created</th><th scope="col" className="r"><span className="sr">Trade</span></th></tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.poolId} className={pinned && i === 0 ? "t-pinned" : undefined} style={{ "--i": Math.min(i, 14) } as React.CSSProperties}>
              <td className="t-rank">{pinned && i === 0 ? <span className="t-pin" title="Pinned">★</span> : start + i - off}</td>
              <td><a className="t-rowlink" href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a><span className={`t-badge ${p.protocol}`}>{p.protocol}</span>{p.hooks !== ZERO_ADDRESS && <span className="t-badge hook" title={`Hook ${p.hooks}`}>hook</span>}</td>
              <td>{feeLabel(p.fee)}</td>
              <BarCell value={p.tvlRefUsd} max={maxTvl}>{usd(p.tvlRefUsd)}</BarCell>
              <BarCell value={p.volumeUsd24h} max={maxVol}>{usd(p.volumeUsd24h)}</BarCell>
              <td className="r">{p.feesUsd24h > 0 && p.tvlUsd !== null && p.tvlUsd >= 1000 ? <span className="pf-aprv">{apr((p.feesUsd24h * 365) / p.tvlUsd)}</span> : "–"}</td>
              <BarCell value={p.swaps24h} max={maxSwaps}>{p.swaps24h.toLocaleString("en-US")}</BarCell>
              <td className="r">{ago(p.createdAt)}</td>
              <td className="r"><a className="t-trade" href={`/terminal/pools/${p.poolId}#trade`}>Add liquidity</a></td>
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

/** A stat tile. `spark` adds a row of mini columns under the value: recent history, newest on the right. */
export function Tile({ label, value, note, spark }: { label: string; value: string; note?: string; spark?: number[] }) {
  const max = spark?.length ? Math.max(...spark, 0) : 0;
  return (
    <div className="t-tile">
      <div className="t-tile-label">{label}</div>
      <div className="t-tile-value">{value}</div>
      {note && <div className="t-tile-note">{note}</div>}
      {spark && spark.length > 1 && max > 0 && (
        <div className="t-spark" aria-hidden="true">
          {spark.map((v, i) => <i key={i} style={{ height: `${Math.max(6, (v / max) * 100)}%`, "--i": i } as React.CSSProperties} />)}
        </div>
      )}
    </div>
  );
}
