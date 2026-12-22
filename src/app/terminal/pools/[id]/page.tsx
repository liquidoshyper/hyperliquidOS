import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { SwapPanel } from "@/components/terminal/SwapPanel";
import { AddLiquidity } from "@/components/terminal/AddLiquidity";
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
  return (
    <>
      <p className="t-crumb"><a href="/terminal/pools">Pools</a> / {short(p.poolId, 10, 6)}</p>
      <h1 className="t-h1"><PairName pool={p} /> <span className={`t-badge ${p.protocol}`}>Uniswap {p.protocol}</span></h1>
      <AutoRefresh seconds={20} />
      {actions && p.token0.decimals !== null && p.token1.decimals !== null && (
        <div className="t-actions">
          <a className="t-btn ghost" href={`/terminal/optimizer?pool=${p.poolId}`}>Compare ranges</a>
          {vault ? <a className="t-btn ghost" href={`/terminal/vaults/${vault}`}>Vault</a> : factory && <CreateVault factory={factory} poolId={p.poolId} poolKey={poolKey} />}
          <AddLiquidity protocol={p.protocol} poolId={p.poolId} poolKey={poolKey}
            token0={{ address: p.token0.address, symbol: p.token0.symbol || "token 0", decimals: p.token0.decimals }} token1={{ address: p.token1.address, symbol: p.token1.symbol || "token 1", decimals: p.token1.decimals }} />
        </div>
      )}
      <p className="t-lead">
        Fee {feeLabel(p.fee)} · tick spacing {p.tickSpacing} · created {ago(p.createdAt)}
        {p.hooks !== ZERO_ADDRESS && <> · hook <a href={`${EXPLORER}/address/${p.hooks}`} target="_blank" rel="noopener noreferrer">{short(p.hooks)}</a></>}
      </p>
      <div className="t-tiles">
        <Tile label={`Price, ${base.symbol || "token"} in ${quote.symbol || "token"}`} value={num(price, 6)} note={(invert ? p.price1Usd : p.price0Usd) !== null ? usd(invert ? p.price1Usd : p.price0Usd, { compact: false }) : undefined} />
        <Tile label="TVL, reference side" value={usd(p.tvlRefUsd)} note={p.tvlUsd !== null ? `Both sides at current prices: ${usd(p.tvlUsd)}` : "One side has no price"} />
        <Tile label="Volume, 24h" value={usd(p.volumeUsd24h)} note={`${p.swaps24h.toLocaleString("en-US")} swaps`} />
        <Tile label="LP fees, 24h" value={usd(p.feesUsd24h)} note="From the fee recorded on each swap" />
      </div>
      {canTrade && (
        <SwapPanel poolId={p.poolId} poolKey={poolKey} protocol={p.protocol}
          base={{ address: base.address, symbol: base.symbol || "token", decimals: base.decimals! }} quote={{ address: quote.address, symbol: quote.symbol || "token", decimals: quote.decimals! }} />
      )}
      <section className="t-section">
        <div className="t-section-head"><h2>Price, {base.symbol || "token"} in {quote.symbol || "token"}</h2><span className="t-muted">Hourly close, last {p.hours.length} trading hours</span></div>
        <HourChart points={pricePoints} kind="line" format="number" label={`Hourly closing price of ${base.symbol || "token"} in ${quote.symbol || "token"}`} />
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Volume per hour</h2><span className="t-muted">USD at the current price</span></div>
        <HourChart points={volumePoints} kind="columns" format="usd" label="Hourly swap volume in USD at the current price" />
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Liquidity by price</h2><span className="t-muted">{dist.inUsd ? "USD at current prices" : "Liquidity units"}, within 100x of the current price{p.ticksTruncated ? ", first 4,000 ticks only" : ""}</span></div>
        <LiquidityChart bars={bars} usd={dist.inUsd} unit={`${quote.symbol || "token"} per ${base.symbol || "token"}`} />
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
