import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { BarCell, maxOf, PairName, Tile } from "@/components/terminal/parts";
import { getPool, listPools } from "@/lib/terminal/data";
import { feeLabel, priceAtTick, REFERENCE_TOKENS, usd } from "@/lib/terminal/format";
import { analyseRanges } from "@/lib/terminal/optimizer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Optimizer · HYLQ Terminal" };

const pctText = (v: number | null) => (v === null ? "–" : (v * 100).toLocaleString("en-US", { maximumFractionDigits: v < 0.1 ? 1 : 0 }) + "%");
const sig = (v: number) => v.toLocaleString("en-US", { maximumSignificantDigits: 5 });

export default async function OptimizerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = ((Array.isArray(sp.pool) ? sp.pool[0] : sp.pool) ?? "").toLowerCase();
  const pool = /^0x(?:[0-9a-f]{64}|[0-9a-f]{40})$/.test(id) ? await getPool(id) : null;

  if (!pool) {
    const { rows } = await listPools({ sort: "volume", pageSize: 20 });
    return (
      <>
        <div className="t-headrow"><h1 className="t-h1">Optimizer</h1></div>
        <p className="t-lead">Compare price ranges for a pool before you add liquidity: how often each range held the price last week, how hard it works your capital, and what it would have earned in fees over the last day. Pick a pool.</p>
        {id && <p className="t-empty">That pool was not found.</p>}
        {rows.length === 0 ? <p className="t-empty">Pools appear here once chain history is fully indexed.</p> : (
          <div className="t-table-wrap"><table className="t-table ranked">
            <thead><tr><th scope="col" className="t-rank">#</th><th scope="col">Pool</th><th scope="col">Fee</th><th scope="col" className="r">Volume 24h</th><th scope="col" className="r">Fees 24h</th><th scope="col" className="r" aria-label="Compare ranges" /></tr></thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={p.poolId} style={{ "--i": Math.min(i, 14) } as React.CSSProperties}>
                  <td className="t-rank">{i + 1}</td>
                  <td><a className="t-rowlink" href={`/terminal/optimizer?pool=${p.poolId}`}><PairName pool={p} /> <span className={`t-badge ${p.protocol}`}>{p.protocol}</span></a></td>
                  <td>{feeLabel(p.fee)}</td>
                  <td className="r">{usd(p.volumeUsd24h)}</td>
                  <td className="r">{usd(p.feesUsd24h)}</td>
                  <td className="r"><a className="t-trade" href={`/terminal/optimizer?pool=${p.poolId}`}>Compare ranges</a></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <p className="t-foot">The 20 pools with the most volume in the last 24 hours. Any pool works: open it and choose Compare ranges.</p>
      </>
    );
  }

  const a = analyseRanges(pool);
  const baseIs1 = REFERENCE_TOKENS.has(pool.token0.address) && !REFERENCE_TOKENS.has(pool.token1.address);
  const base = baseIs1 ? pool.token1 : pool.token0, quote = baseIs1 ? pool.token0 : pool.token1;
  const raw = pool.tick === null ? null : priceAtTick(pool.tick, pool.token0.decimals, pool.token1.decimals);
  const price = raw === null ? null : baseIs1 ? 1 / raw : raw;
  const maxFees = maxOf(a.rows.map((r) => r.feesPer1000)), maxEff = maxOf(a.rows.map((r) => r.efficiency));
  const best = a.rows.filter((r) => r.feesPer1000 !== null).sort((x, y) => (y.feesPer1000 ?? 0) - (x.feesPer1000 ?? 0))[0];
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1"><PairName pool={pool} /> <span className={`t-badge ${pool.protocol}`}>Uniswap {pool.protocol}</span></h1><AutoRefresh seconds={30} /></div>
      <p className="t-lead">Range comparison for this pool, fee {feeLabel(pool.fee)}. Each range is centred on the current price. <a href={`/terminal/pools/${pool.poolId}`}>Open the pool</a> · <a href="/terminal/optimizer">Pick another pool</a></p>
      <div className="t-tiles">
        <Tile label={`Price, ${base.symbol || "token"} in ${quote.symbol || "token"}`} value={price === null ? "–" : sig(price)} />
        <Tile label="Fees to LPs, 24h" value={usd(pool.feesUsd24h)} />
        <Tile label="Total liquidity" value={usd(pool.tvlUsd)} />
        <Tile label="Hourly closes used" value={a.hoursUsed.toLocaleString("en-US")} note="hours with trades, last 7 days" />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Ranges compared</h2><span className="t-muted">For a $1,000 position, from past data</span></div>
        <div className="t-table-wrap"><table className="t-table">
          <thead><tr><th scope="col">Range</th><th scope="col" className="r">Price bounds</th><th scope="col" className="r">Time in range, 7d</th><th scope="col" className="r">Capital efficiency</th><th scope="col" className="r">Fees last 24h per $1,000</th></tr></thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.label} className={best && r.label === best.label ? "op-best" : undefined}>
                <td><b>{r.label}</b>{best && r.label === best.label && <span className="t-badge op-tag">highest past fees</span>}</td>
                <td className="r">{r.width === null || price === null ? "all prices" : `${sig(price * (1 - r.width))} to ${sig(price * (1 + r.width))}`}</td>
                <BarCell value={r.inRange} max={1}>{pctText(r.inRange)}</BarCell>
                <BarCell value={r.efficiency} max={maxEff}>{r.efficiency.toLocaleString("en-US", { maximumFractionDigits: 1 })}x</BarCell>
                <BarCell value={r.feesPer1000} max={maxFees}>{r.feesPer1000 === null ? "–" : usd(r.feesPer1000, { compact: false })}</BarCell>
              </tr>
            ))}
          </tbody>
        </table></div>
        {a.feeNote && <p className="t-sub op-note">{a.feeNote}</p>}
      </section>
      <p className="t-foot">
        How to read this. Time in range: the share of the last week&apos;s hourly closing prices (hours with at least one swap) that sat inside the range drawn around today&apos;s price; fewer than 12 hours of data shows a dash.
        Capital efficiency: the liquidity a dollar provides in that range compared with the same dollar over the full range. Fees per $1,000: the pool&apos;s LP fees of the last 24 hours, times the share of active liquidity a $1,000 position in that range would have held, times its time in range.
        It assumes fees are spread evenly over active liquidity and that the position is never rebalanced; it leaves out gas, swap costs and the change in the value of the two tokens (impermanent loss). All figures come from past chain data.
      </p>
    </>
  );
}
