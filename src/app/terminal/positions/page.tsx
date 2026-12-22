import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { RemoveLiquidity } from "@/components/terminal/RemoveLiquidity";
import { AddLiquidity } from "@/components/terminal/AddLiquidity";
import { Rebalance } from "@/components/terminal/Rebalance";
import { actionsEnabled } from "@/lib/terminal/actions";
import { CollectButton } from "@/components/terminal/CollectButton";
import { PairName, Tile } from "@/components/terminal/parts";
import { ConnectWallet } from "@/components/terminal/ConnectWallet";
import { feeLabel, num, priceAtTick, REFERENCE_TOKENS, short, usd, ZERO_ADDRESS } from "@/lib/terminal/format";
import { listPositions } from "@/lib/terminal/positions";

export const dynamic = "force-dynamic";
export default async function PositionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // Wallet transactions switch on once the indexer has caught up (or on a deploy preview).
  const COLLECT_ENABLED = await actionsEnabled();
  const owner = ((Array.isArray(sp.owner) ? sp.owner[0] : sp.owner) ?? "").trim().toLowerCase();
  const valid = /^0x[0-9a-f]{40}$/.test(owner);
  const result = valid ? await listPositions(owner) : null;
  // A total is only shown when at least one position could be priced; unpriced ones are left out of it.
  const sum = (pick: (p: NonNullable<typeof result>["positions"][number]) => number | null) => {
    const vs = (result?.positions ?? []).map(pick).filter((v): v is number => v !== null);
    return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
  };
  const total = sum((p) => p.valueUsd);
  const fees = sum((p) => p.feesUsd);
  const unpriced = result?.positions.filter((p) => p.valueUsd === null).length ?? 0;
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Positions <span className="t-badge">beta</span></h1>{result && <AutoRefresh seconds={30} />}</div>
      <p className="t-lead">Uniswap v4 and v3 liquidity positions held by a wallet on Elysium.{COLLECT_ENABLED ? " Viewing is read-only; collecting fees or removing liquidity asks your wallet to confirm a transaction." : " Read-only: this page never asks for a signature or sends a transaction."}</p>
      <form className="t-owner" action="/terminal/positions" method="get">
        <label className="sr" htmlFor="owner">Wallet address</label>
        <input id="owner" name="owner" type="text" inputMode="text" placeholder="0x… wallet address" defaultValue={owner} maxLength={42} spellCheck={false} autoComplete="off" />
        <button type="submit" className="t-btn">Show positions</button>
        <ConnectWallet compact />
      </form>
      {owner && !valid && <p className="t-note">That is not a wallet address. It should start with 0x and have 40 more characters.</p>}
      {result && (
        <>
          <div className="t-tiles">
            <Tile label="Open positions" value={result.positions.length.toLocaleString("en-US")} note={result.closed ? `${result.closed} closed` : undefined} />
            <Tile label="Value" value={usd(total)} note={unpriced ? `${unpriced} without a price left out` : "Both sides at current prices"} />
            <Tile label="Uncollected fees" value={result.feesLive ? usd(fees) : "–"} note={result.feesLive ? "Read from the chain just now" : "The chain could not be reached"} />
          </div>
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
                  return (
                    <tr key={p.protocol + p.tokenId + p.poolId + p.tickLower}>
                      <td><a className="t-rowlink" href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a><span className={`t-badge ${p.protocol}`}>{p.protocol}</span>{p.hooks !== ZERO_ADDRESS && <span className="t-badge hook">hook</span>}<div className="t-sub">#{p.tokenId} · fee {feeLabel(p.fee)}</div></td>
                      <td>{p.inRange === null ? "–" : p.inRange ? <span className="t-state in"><i aria-hidden="true" />In range</span> : <span className="t-state out"><i aria-hidden="true" />Out of range</span>}</td>
                      <td>{lo} to {hi}<div className="t-sub">{quote} per {base}</div></td>
                      <td className="r">{num(p.amount0, 4)} {s0}<div className="t-sub">{num(p.amount1, 4)} {s1}</div></td>
                      <td className="r">{usd(p.valueUsd)}</td>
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
                        )}</td>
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
