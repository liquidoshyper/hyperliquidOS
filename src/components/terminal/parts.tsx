import type { PoolRow, Status, TokenRef } from "@/lib/terminal/data";
import { ago, feeLabel, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";

/** Symbols come from token contracts and anyone can copy a known one, so the address always rides along. */
export function TokenName({ token }: { token: TokenRef }) {
  const reference = REFERENCE_TOKENS.has(token.address);
  return (
    <span className="t-token">
      <span className="t-sym">{token.symbol || "Unknown"}</span>
      {reference ? <span className="t-badge" title="Reference token used for pricing">ref</span>
        : <span className="t-addr">{short(token.address, 6, 4)}</span>}
    </span>
  );
}

export function PairName({ pool }: { pool: Pick<PoolRow, "token0" | "token1"> }) {
  return <span className="t-pair"><TokenName token={pool.token0} /><span className="t-slash">/</span><TokenName token={pool.token1} /></span>;
}

export function StatusBar({ status }: { status: Status }) {
  if (!status.ready) return <div className="t-status warn" role="status"><span className="t-dot" />Indexer has not written data yet.</div>;
  const lag = status.lagSeconds ?? Infinity;
  const state = lag < 120 ? "ok" : lag < 3600 ? "warn" : "bad";
  const text =
    state === "ok" ? "Live" : state === "warn" ? "Delayed" : "Catching up with chain history";
  return (
    <div className={`t-status ${state}`} role="status">
      <span className="t-dot" aria-hidden="true" />
      <span>{text}</span>
      <span className="t-status-sep">Elysium block {status.block?.toLocaleString("en-US")}</span>
      {status.blockTime && <span className="t-status-sep">data as of {ago(status.blockTime)}</span>}
      {!status.statsReady && <span className="t-status-sep">TVL and volume appear once history is fully indexed</span>}
    </div>
  );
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
              <td><a className="t-rowlink" href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a>{p.hooks !== ZERO_ADDRESS && <span className="t-badge hook" title={`Hook ${p.hooks}`}>hook</span>}</td>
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
