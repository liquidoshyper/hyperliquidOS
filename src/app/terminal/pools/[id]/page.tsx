import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { PoolDesk } from "@/components/terminal/PoolDesk";
import { CreateVault } from "@/components/terminal/VaultFactory";
import { actionsEnabled } from "@/lib/terminal/actions";
import { vaultFactory } from "@/lib/terminal/platform";
import { factoryVaultOf } from "@/lib/terminal/vault";
import { DEFAULT_VAULT_POOL, FIRST_VAULT } from "@/lib/terminal/vault-shared";
import { HourChart } from "@/components/terminal/HourChart";
import { LiquidityChart } from "@/components/terminal/LiquidityChart";
import { PairName, Tile } from "@/components/terminal/parts";
import { getPool } from "@/lib/terminal/data";
import { liquidityBins } from "@/lib/terminal/liquidity";
import { ago, EXPLORER, feeLabel, fromRaw, num, priceAtTick, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";

export const dynamic = "force-dynamic";

export default async function PoolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getPool(id);
  if (!p) notFound();
  const { token0: t0, token1: t1 } = p;
  // Quote the non-reference token in the reference token when there is one (e.g. HYLQ in HYPE).
  const invert = REFERENCE_TOKENS.has(t0.address) && !REFERENCE_TOKENS.has(t1.address);
  const base = invert ? t1 : t0;
  const quote = invert ? t0 : t1;
  const px = (tick: number) => {
    const v = priceAtTick(tick, t0.decimals, t1.decimals);
    return v === null ? null : invert ? 1 / v : v;
  };
  const price = p.tick === null ? null : px(p.tick);
  const pricePoints = p.hours.flatMap((h) => { const v = px(h.closeTick); return v === null || !Number.isFinite(v) ? [] : [{ t: h.hour, v }]; });
  // Volume per hour on the reference side when there is one, valued at the current price.
  const side = REFERENCE_TOKENS.has(t0.address) ? 0 : REFERENCE_TOKENS.has(t1.address) ? 1 : p.price0Usd !== null ? 0 : 1;
  const sidePrice = side === 0 ? p.price0Usd : p.price1Usd;
  const sideDecimals = side === 0 ? t0.decimals : t1.decimals;
  const volumePoints = sidePrice === null ? [] : p.hours.flatMap((h) => {
    const a = fromRaw(side === 0 ? h.volume0 : h.volume1, sideDecimals);
    return a === null ? [] : [{ t: h.hour, v: a * sidePrice }];
  });
  // Liquidity by price band, shown in the same quote direction as the price above.
  const dist = p.tick !== null && t0.decimals !== null && t1.decimals !== null
    ? liquidityBins(p.ticks, p.tick, { decimals0: t0.decimals, decimals1: t1.decimals, price0Usd: p.price0Usd, price1Usd: p.price1Usd, tickSpacing: p.tickSpacing })
    : { bins: [], inUsd: false };
  const bars = dist.bins.map((b) => (invert ? { from: 1 / b.priceUpper, to: 1 / b.priceLower, value: b.value, current: b.current } : { from: b.priceLower, to: b.priceUpper, value: b.value, current: b.current }));
  if (invert) bars.reverse();
  const amt = (raw: string | null, d: number | null) => { const v = fromRaw(raw, d); return v === null ? "–" : num(Math.abs(v), 4); };
  const actions = await actionsEnabled();
  const poolKey = { currency0: p.token0.address as `0x${string}`, currency1: p.token1.address as `0x${string}`, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks as `0x${string}` };
  // One vault per pool: the first vault for its pool, otherwise whatever the factory has made (or can make).
  const factory = p.protocol === "v4" ? vaultFactory() : null;
  const vault = p.poolId === DEFAULT_VAULT_POOL ? FIRST_VAULT : factory ? await factoryVaultOf(p.poolId) : null;
  const canTrade = actions && base.decimals !== null && quote.decimals !== null;
  const tok = (t: typeof t0, fallback: string) => ({ address: t.address, symbol: t.symbol || fallback, decimals: t.decimals! });
  const chg = pricePoints.length > 1 && pricePoints[0].v > 0 ? (pricePoints[pricePoints.length - 1].v - pricePoints[0].v) / pricePoints[0].v : null;
  return (
    <>
      <p className="t-crumb"><a href="/terminal/pools">Pools</a> / {short(p.poolId, 10, 6)}</p>
      <AutoRefresh seconds={20} />
      <div className="nx-split">
        <div className="nx-main">
          <div className="t-tiles nx-bar">
            <Tile label="Pool TVL" value={usd(p.tvlRefUsd)} note={p.tvlUsd !== null ? `Both sides: ${usd(p.tvlUsd)}` : "Reference side"} />
            <Tile label="Volume, 24h" value={usd(p.volumeUsd24h)} note={`${p.swaps24h.toLocaleString("en-US")} swaps`} />
            <Tile label="LP fees, 24h" value={usd(p.feesUsd24h)} note={p.feesUsd24h > 0 && p.tvlUsd !== null && p.tvlUsd >= 1000 ? `${(((p.feesUsd24h * 365) / p.tvlUsd) * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}% a year at this pace` : "From each swap"} />
            <Tile label="Fee tier" value={feeLabel(p.fee)} note={`Tick spacing ${p.tickSpacing}`} />
          </div>
          <div className="nx-card nx-chartcard">
            <div className="nx-pairhead">
              <h1 className="t-h1"><PairName pool={p} /> <span className={`t-badge ${p.protocol}`}>Uniswap {p.protocol}</span></h1>
              <div className="nx-px"><b>{num(price, 6)}</b> <span>{quote.symbol || "token"}</span>{chg !== null && <em className={chg >= 0 ? "up" : "down"}>{chg >= 0 ? "+" : ""}{(chg * 100).toFixed(2)}%</em>}</div>
            </div>
            <HourChart range points={pricePoints} kind="line" format="number" label={`Hourly closing price of ${base.symbol || "token"} in ${quote.symbol || "token"}`} />
            <div className="nx-subhead"><h2>Liquidity by price</h2><span className="t-muted">{dist.inUsd ? "USD at current prices" : "Liquidity units"}{p.ticksTruncated ? ", first 4,000 ticks only" : ""}</span></div>
            <LiquidityChart bars={bars} usd={dist.inUsd} unit={`${quote.symbol || "token"} per ${base.symbol || "token"}`} />
          </div>
          <p className="t-lead nx-facts">
            Created {ago(p.createdAt)}
            {p.hooks !== ZERO_ADDRESS && <> · hook <a href={`${EXPLORER}/address/${p.hooks}`} target="_blank" rel="noopener noreferrer">{short(p.hooks)}</a></>}
            {actions && p.token0.decimals !== null && p.token1.decimals !== null && <> · <a href={`/terminal/optimizer?pool=${p.poolId}`}>Compare ranges</a></>}
            {vault && <> · <a href={`/terminal/vaults/${vault}`}>Open this pool&apos;s vault</a></>}
          </p>
          {actions && !vault && factory && p.token0.decimals !== null && p.token1.decimals !== null && <div className="t-actions"><CreateVault factory={factory} poolId={p.poolId} poolKey={poolKey} /></div>}
        </div>
        {canTrade && (
          <aside className="nx-aside">
            <PoolDesk poolId={p.poolId} poolKey={poolKey} protocol={p.protocol} token0={tok(t0, "token 0")} token1={tok(t1, "token 1")} base={tok(base, "token")} quote={tok(quote, "token")}
              usd={{ base: invert ? p.price1Usd : p.price0Usd, quote: invert ? p.price0Usd : p.price1Usd }}
              live={p.tick !== null && p.sqrtPriceX96 ? { tick: p.tick, sqrtPriceX96: p.sqrtPriceX96, invert } : null} />
          </aside>
        )}
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Volume per hour</h2><span className="t-muted">USD at the current price</span></div>
        <HourChart points={volumePoints} kind="columns" format="usd" label="Hourly swap volume in USD at the current price" />
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Liquidity held</h2></div>
        <div className="t-tiles">
          <Tile label={t0.symbol || short(t0.address)} value={amt(p.tvl0, t0.decimals)} note={p.price0Usd !== null && fromRaw(p.tvl0, t0.decimals) !== null ? usd(fromRaw(p.tvl0, t0.decimals)! * p.price0Usd) : undefined} />
          <Tile label={t1.symbol || short(t1.address)} value={amt(p.tvl1, t1.decimals)} note={p.price1Usd !== null && fromRaw(p.tvl1, t1.decimals) !== null ? usd(fromRaw(p.tvl1, t1.decimals)! * p.price1Usd) : undefined} />
        </div>
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Recent activity</h2></div>
        {p.events.length === 0 ? <p className="t-empty">No activity yet.</p> : (
          <div className="t-table-wrap"><table className="t-table">
            <thead><tr><th scope="col">Type</th><th scope="col" className="r">{t0.symbol || "Token 0"}</th><th scope="col" className="r">{t1.symbol || "Token 1"}</th><th scope="col">Account</th><th scope="col" className="r">Time</th><th scope="col">Tx</th></tr></thead>
            <tbody>
              {p.events.map((e) => {
                const kind = e.kind === "swap" ? (Number(e.amount0) < 0 ? `Sell ${t0.symbol || "token 0"}` : `Buy ${t0.symbol || "token 0"}`)
                  : e.kind === "donate" ? "Donate" : Number(e.liquidityDelta) >= 0 ? "Add liquidity" : "Remove liquidity";
                return (
                  <tr key={e.txHash + e.blockNumber + e.kind + e.amount0 + e.liquidityDelta}>
                    <td>{kind}</td>
                    <td className="r">{e.kind === "modify_liquidity" ? "–" : amt(e.amount0, t0.decimals)}</td>
                    <td className="r">{e.kind === "modify_liquidity" ? "–" : amt(e.amount1, t1.decimals)}</td>
                    <td><a href={`${EXPLORER}/address/${e.sender}`} target="_blank" rel="noopener noreferrer">{short(e.sender)}</a></td>
                    <td className="r">{ago(e.time)}</td>
                    <td><a href={`${EXPLORER}/tx/${e.txHash}`} target="_blank" rel="noopener noreferrer">{short(e.txHash)}</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="t-section t-meta">
        <div>Pool id <code>{p.poolId}</code></div>
        <div>{t0.symbol || "Token 0"} <code>{t0.address === ZERO_ADDRESS ? "native HYPE" : t0.address}</code></div>
        <div>{t1.symbol || "Token 1"} <code>{t1.address}</code></div>
        <div>Created in <a href={`${EXPLORER}/tx/${p.createdTx}`} target="_blank" rel="noopener noreferrer">{short(p.createdTx)}</a> at block {p.createdBlock.toLocaleString("en-US")}</div>
      </section>
    </>
  );
}
