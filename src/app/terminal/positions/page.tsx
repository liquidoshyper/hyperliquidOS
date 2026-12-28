import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { RemoveLiquidity } from "@/components/terminal/RemoveLiquidity";
import { HedgeQuote } from "@/components/terminal/HedgeQuote";
import { AddLiquidity } from "@/components/terminal/AddLiquidity";
import { Rebalance } from "@/components/terminal/Rebalance";
import { actionsEnabled } from "@/lib/terminal/actions";
import { CollectButton } from "@/components/terminal/CollectButton";
import { BarCell, PairName, Tile, TokenName } from "@/components/terminal/parts";
import { HourChart } from "@/components/terminal/HourChart";
import { getPortfolio, poolFeeAprs } from "@/lib/terminal/portfolio";
import { ConnectWallet } from "@/components/terminal/ConnectWallet";
import { apr, feeLabel, num, priceAtTick, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";
import { listPositions } from "@/lib/terminal/positions";

export const dynamic = "force-dynamic";
/** Assets a Hypercall option can hedge, by token: native HYPE, WHYPE and kHYPE, Unit Bitcoin, Unit Ethereum. */
const HEDGE_ASSET = new Map<string, "HYPE" | "BTC" | "ETH">([
  ["0x0000000000000000000000000000000000000000", "HYPE"], ["0xba876237b0f021a6c6d852d6c26e107997cc5e81", "HYPE"], ["0x248888d396a546a69a188f3deb476964e581e9d0", "HYPE"],
  ["0xe9c29585eae4b9a55b02a9605aea892b40d972e8", "BTC"], ["0x7a66a75fe41bc26867c17fe1bc7d1c076ebd4ecd", "ETH"],
]);

export default async function PositionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // Wallet transactions switch on once the indexer has caught up (or on a deploy preview).
  const COLLECT_ENABLED = await actionsEnabled();
  const owner = ((Array.isArray(sp.owner) ? sp.owner[0] : sp.owner) ?? "").trim().toLowerCase();
  const valid = /^0x[0-9a-f]{40}$/.test(owner);
  const [result, portfolio] = valid ? await Promise.all([listPositions(owner), getPortfolio(owner).catch(() => null)]) : [null, null];
  const aprs = result ? await poolFeeAprs([...new Set(result.positions.map((p) => p.poolId))]).catch(() => new Map<string, number>()) : new Map<string, number>();
  // A total is only shown when at least one position could be priced; unpriced ones are left out of it.
  const sum = (pick: (p: NonNullable<typeof result>["positions"][number]) => number | null) => {
    const vs = (result?.positions ?? []).map(pick).filter((v): v is number => v !== null);
    return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
  };
  const total = sum((p) => p.valueUsd);
  const fees = sum((p) => p.feesUsd);
  const unpriced = result?.positions.filter((p) => p.valueUsd === null).length ?? 0;
  const shown = portfolio ? [...portfolio.assets.filter((a) => a.valueUsd !== null), ...portfolio.assets.filter((a) => a.valueUsd === null).slice(0, 8)] : [];
  const hidden = portfolio ? portfolio.assets.length - shown.length : 0;
  const maxValue = Math.max(0, ...shown.map((a) => a.valueUsd ?? 0));
  const net = portfolio ? portfolio.totalUsd + (total ?? 0) + (result?.feesLive ? fees ?? 0 : 0) : null;
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Portfolio <span className="t-badge">beta</span></h1>{result && <AutoRefresh seconds={30} />}</div>
      <p className="t-lead">Tokens and Uniswap v4 and v3 liquidity positions held by a wallet on Elysium.{COLLECT_ENABLED ? " Viewing is read-only; collecting fees or removing liquidity asks your wallet to confirm a transaction." : " Read-only: this page never asks for a signature or sends a transaction."}</p>
      {!owner ? (
        <div className="nx-card nx-emptywallet">
          <h2>Connect a wallet to see your portfolio</h2>
          <p>Your balances, liquidity positions, uncollected fees and fee APR all appear here once a wallet is connected.</p>
          <ConnectWallet />
          <form className="t-owner" action="/terminal/positions" method="get">
            <label className="sr" htmlFor="owner">Wallet address</label>
            <input id="owner" name="owner" type="text" inputMode="text" placeholder="Or paste any 0x… wallet address" maxLength={42} spellCheck={false} autoComplete="off" />
            <button type="submit" className="t-btn ghost">Show wallet</button>
          </form>
        </div>
      ) : (
        <form className="t-owner" action="/terminal/positions" method="get">
        <label className="sr" htmlFor="owner">Wallet address</label>
        <input id="owner" name="owner" type="text" inputMode="text" placeholder="0x… wallet address" defaultValue={owner} maxLength={42} spellCheck={false} autoComplete="off" />
        <button type="submit" className="t-btn ghost">Show wallet</button>
        <ConnectWallet compact />
        </form>
      )}
      {owner && !valid && <p className="t-note">That is not a wallet address. It should start with 0x and have 40 more characters.</p>}
      {result && (
        <>
          {portfolio ? (
            <>
              <div className="pf-hero">
                <div className="pf-total">
                  <span className="pf-label">Total assets</span>
                  <strong>{usd(net, { compact: false })}</strong>
                  <span className="pf-sub">
                    {portfolio.change7d !== null && <b className={portfolio.change7d >= 0 ? "up" : "down"}>{portfolio.change7d >= 0 ? "+" : ""}{(portfolio.change7d * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% wallet tokens, 7d</b>}
                    <span>{short(owner)}</span>
                  </span>
                  <dl className="pf-split">
                    <div><dt>Wallet tokens</dt><dd>{usd(portfolio.totalUsd)}</dd></div>
                    <div><dt>Liquidity positions</dt><dd>{usd(total)}</dd></div>
                    <div><dt>Uncollected fees</dt><dd>{result.feesLive ? usd(fees) : "–"}</dd></div>
                  </dl>
                </div>
                <div className="pf-chart">
                  {portfolio.history.length > 1
                    ? <HourChart points={portfolio.history} kind="line" format="usd" label="Wallet tokens held today, valued at each hour's prices, last 7 days" />
                    : <p className="t-empty">A value chart appears once this wallet holds tokens with a price.</p>}
                </div>
              </div>
              <section className="t-section">
                <div className="t-section-head"><h2>Assets</h2><span className="t-muted">{portfolio.assets.length.toLocaleString("en-US")} tokens with a balance{portfolio.unpriced ? `, ${portfolio.unpriced} without a price` : ""}</span></div>
                {shown.length === 0 ? <p className="t-empty">This wallet holds no tokens on Elysium.</p> : (
                  <div className="t-table-wrap"><table className="t-table">
                    <thead><tr><th scope="col">Asset</th><th scope="col" className="r">Balance</th><th scope="col" className="r">Price</th><th scope="col" className="r">Value</th><th scope="col" className="r" aria-label="Actions" /></tr></thead>
                    <tbody>
                      {shown.map((a) => (
                        <tr key={a.address}>
                          <td><a className="t-rowlink" href={`/terminal/tokens/${a.address}`}><TokenName token={a} /></a></td>
                          <td className="r">{a.balance === null ? "–" : num(a.balance, 6)}</td>
                          <td className="r">{a.priceUsd === null ? "–" : usd(a.priceUsd, { compact: false })}</td>
                          <BarCell value={a.valueUsd} max={maxValue}>{usd(a.valueUsd)}</BarCell>
                          <td className="r">{a.hasPool && <span className="pf-acts"><a className="t-trade" href={`/terminal/tokens/${a.address}/trade`}>Swap</a><a className="t-trade" href={`/terminal/tokens/${a.address}/trade?to=add`}>Add liquidity</a><a className="t-trade ghost" href={`/terminal/pools?token=${a.address}`}>Pools</a></span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
                {(hidden > 0 || portfolio.truncated) && <p className="t-sub" style={{ marginTop: 10 }}>{hidden > 0 ? `${hidden.toLocaleString("en-US")} more tokens without a price are not listed. ` : ""}{portfolio.truncated ? "This wallet holds more tokens than this page reads." : ""}</p>}
              </section>
              <div className="t-section-head" style={{ marginTop: 28 }}><h2>Liquidity positions</h2><span className="t-muted">{result.positions.length.toLocaleString("en-US")} open{result.closed ? `, ${result.closed} closed` : ""}{unpriced ? `, ${unpriced} without a price left out of the value` : ""}</span></div>
            </>
          ) : (
          <div className="t-tiles">
            <Tile label="Open positions" value={result.positions.length.toLocaleString("en-US")} note={result.closed ? `${result.closed} closed` : undefined} />
            <Tile label="Value" value={usd(total)} note={unpriced ? `${unpriced} without a price left out` : "Both sides at current prices"} />
            <Tile label="Uncollected fees" value={result.feesLive ? usd(fees) : "–"} note={result.feesLive ? "Read from the chain just now" : "The chain could not be reached"} />
          </div>
          )}
          {result.positions.length === 0 ? (
            <p className="t-empty">No open positions found for {short(owner)}. v4 positions minted after the indexed block, and positions held through other contracts, do not show here yet.</p>
          ) : (
            <div className="t-table-wrap" style={{ marginTop: 16 }}><table className="t-table">
              <thead><tr><th scope="col">Pool</th><th scope="col">Status</th><th scope="col">Price range</th><th scope="col" className="r">Holds</th><th scope="col" className="r">Value</th><th scope="col" className="r">Uncollected fees</th></tr></thead>
              <tbody>
                {result.positions.map((p) => {
                  const invert = REFERENCE_TOKENS.has(p.token0.address) && !REFERENCE_TOKENS.has(p.token1.address);
                  // Ticks at the very ends of the scale mean "no limit": show 0 and ∞ instead of an unreadable number.
                  const px = (t: number): string => {
                    if (Math.abs(t) >= 887_200) return (t > 0) !== invert ? "∞" : "0";
                    const v = priceAtTick(t, p.token0.decimals, p.token1.decimals);
                    return v === null ? "–" : num(invert ? 1 / v : v, 6);
                  };
                  const lo = px(invert ? p.tickUpper : p.tickLower), hi = px(invert ? p.tickLower : p.tickUpper);
                  const quote = (invert ? p.token0 : p.token1).symbol || "token";
                  const base = (invert ? p.token1 : p.token0).symbol || "token";
                  const s0 = p.token0.symbol || "token 0", s1 = p.token1.symbol || "token 1";
                  // Preview: a hedge quote for the largest hedgeable side of the position (BTC, ETH or HYPE).
                  const sides = [
                    { asset: HEDGE_ASSET.get(p.token0.address), usd: (p.amount0 ?? 0) * (p.price0Usd ?? 0) },
                    { asset: HEDGE_ASSET.get(p.token1.address), usd: (p.amount1 ?? 0) * (p.price1Usd ?? 0) },
                  ].filter((x) => x.asset && x.usd >= 1).sort((a, b) => b.usd - a.usd);
                  const hedge = sides[0] ? { asset: sides[0].asset!, usd: sides[0].usd } : null;
                  return (
                    <tr key={p.protocol + p.tokenId + p.poolId + p.tickLower}>
                      <td><a className="t-rowlink" href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a><span className={`t-badge ${p.protocol}`}>{p.protocol}</span>{p.hooks !== ZERO_ADDRESS && <span className="t-badge hook">hook</span>}<div className="t-sub">#{p.tokenId} · fee {feeLabel(p.fee)}</div></td>
                      <td>{p.inRange === null ? "–" : p.inRange ? <span className="t-state in"><i aria-hidden="true" />In range</span> : <span className="t-state out"><i aria-hidden="true" />Out of range</span>}</td>
                      <td>{lo} to {hi}<div className="t-sub">{quote} per {base}</div></td>
                      <td className="r">{num(p.amount0, 4)} {s0}<div className="t-sub">{num(p.amount1, 4)} {s1}</div></td>
                      <td className="r">{usd(p.valueUsd)}{aprs.has(p.poolId) && <div className="t-sub pf-apr" title="This pool's LP fees of the last 24 hours, annualised against all of its liquidity">Pool fee APR {apr(aprs.get(p.poolId))}</div>}</td>
                      <td className="r">{p.fees0 === null ? "–" : <>{num(p.fees0, 6)} {s0}<div className="t-sub">{num(p.fees1, 6)} {s1}{p.feesUsd !== null ? ` · ${usd(p.feesUsd)}` : ""}</div></>}
                        {COLLECT_ENABLED && ((p.fees0 ?? 0) > 0 || (p.fees1 ?? 0) > 0) && (
                          <CollectButton protocol={p.protocol} tokenId={p.tokenId} owner={owner} currency0={p.token0.address} currency1={p.token1.address} fees={`${num(p.fees0, 6)} ${s0} and ${num(p.fees1, 6)} ${s1}`} />
                        )}
                        {COLLECT_ENABLED && p.token0.decimals !== null && p.token1.decimals !== null && (
                          <RemoveLiquidity protocol={p.protocol} tokenId={p.tokenId} owner={owner} poolId={p.poolId} tickLower={p.tickLower} tickUpper={p.tickUpper}
                            token0={{ address: p.token0.address, symbol: s0, decimals: p.token0.decimals }} token1={{ address: p.token1.address, symbol: s1, decimals: p.token1.decimals }} />
                        )}
                        {COLLECT_ENABLED && p.token0.decimals !== null && p.token1.decimals !== null && (
                          <div className="t-collect">
                            <AddLiquidity protocol={p.protocol} poolId={p.poolId} position={{ tokenId: p.tokenId, owner, tickLower: p.tickLower, tickUpper: p.tickUpper }}
                              poolKey={{ currency0: p.token0.address as `0x${string}`, currency1: p.token1.address as `0x${string}`, fee: p.fee, tickSpacing: 1, hooks: p.hooks as `0x${string}` }}
                              token0={{ address: p.token0.address, symbol: s0, decimals: p.token0.decimals }} token1={{ address: p.token1.address, symbol: s1, decimals: p.token1.decimals }} />
                            {(p.protocol === "v3" || p.tickSpacing > 0) && (
                              <Rebalance protocol={p.protocol} tokenId={p.tokenId} owner={owner} poolId={p.poolId} tickLower={p.tickLower} tickUpper={p.tickUpper}
                                poolKey={{ currency0: p.token0.address as `0x${string}`, currency1: p.token1.address as `0x${string}`, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks as `0x${string}` }}
                                token0={{ address: p.token0.address, symbol: s0, decimals: p.token0.decimals }} token1={{ address: p.token1.address, symbol: s1, decimals: p.token1.decimals }} />
                            )}
                          </div>
                        )}
                        {hedge && <HedgeQuote asset={hedge.asset} exposureUsd={hedge.usd} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
          <p className="t-foot">
            Uniswap v4 ownership is indexed to block {result.indexedTo?.toLocaleString("en-US") ?? "–"}; a v4 position minted after that block does not show yet. Uniswap v3 positions are read live from the chain.
            {result.truncated ? " Only the newest position NFTs are shown (100 for v4, 60 for v3)." : ""} {COLLECT_ENABLED ? "Fees can be collected and liquidity removed here." : ""}
          </p>
        </>
      )}
    </>
  );
}
