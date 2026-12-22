import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { BarCell, Tile } from "@/components/terminal/parts";
import { ConnectWallet } from "@/components/terminal/ConnectWallet";
import { EXPLORER, num, short, usd } from "@/lib/terminal/format";
import { getPoints, POINTS_PER_USD_DAY, REWARD_POOL, SEASON_START } from "@/lib/terminal/rewards";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rewards · HYLQ Terminal" };

export default async function RewardsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const owner = ((Array.isArray(sp.owner) ? sp.owner[0] : sp.owner) ?? "").trim().toLowerCase();
  const valid = /^0x[0-9a-f]{40}$/.test(owner);
  const pts = await getPoints();
  const mine = valid ? pts.rows.find((r) => r.owner === owner) ?? null : null;
  const rank = mine ? pts.rows.indexOf(mine) + 1 : null;
  const max = pts.rows[0]?.points ?? 0;
  const started = new Date(SEASON_START).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Rewards <span className="t-badge">season 1</span></h1><AutoRefresh seconds={60} /></div>
      <p className="t-lead">Provide liquidity to the HYPE/HYLQ pool and earn HYLQ points: {POINTS_PER_USD_DAY} point for every $1 of in-range liquidity, per day. Counted hour by hour from the chain since {started} (UTC). Points may make a wallet eligible for a future $HYLQ distribution. Not guaranteed.</p>
      <div className="rw-cta">
        <a className="t-btn" href={`/terminal/pools/${REWARD_POOL}`}>Add liquidity to HYPE/HYLQ</a>
        <a className="t-btn ghost" href={`/terminal/optimizer?pool=${REWARD_POOL}`}>Compare ranges</a>
      </div>
      <div className="t-tiles">
        <Tile label="Points earned, all wallets" value={num(pts.totalPoints, 2)} note={`${pts.hours.toLocaleString("en-US")} hours counted`} />
        <Tile label="Wallets earning" value={pts.rows.filter((r) => r.inRange > 0).length.toLocaleString("en-US")} note={`${pts.rows.length.toLocaleString("en-US")} with a position`} />
        <Tile label="Liquidity earning now" value={usd(pts.liquidityUsd)} note="In range, through Uniswap's PositionManager" />
        <Tile label="Rate" value={`${POINTS_PER_USD_DAY} / $1 / day`} note="Same for every wallet" />
      </div>
      <section className="t-section">
        <div className="t-section-head"><h2>Your points</h2></div>
        <form className="t-owner" action="/terminal/rewards" method="get">
          <label className="sr" htmlFor="owner">Wallet address</label>
          <input id="owner" name="owner" type="text" placeholder="0x… wallet address" defaultValue={owner} maxLength={42} spellCheck={false} autoComplete="off" />
          <button type="submit" className="t-btn">Show points</button>
          <ConnectWallet compact />
        </form>
        {owner && !valid && <p className="t-note">That is not a wallet address. It should start with 0x and have 40 more characters.</p>}
        {valid && (mine ? (
          <div className="t-tiles">
            <Tile label="Points" value={num(mine.points, 2)} note={`Rank ${rank} of ${pts.rows.length}`} />
            <Tile label="Earning per day now" value={num(mine.liquidityUsd * POINTS_PER_USD_DAY, 2)} note={`${usd(mine.liquidityUsd)} in range`} />
            <Tile label="Positions in this pool" value={mine.positions.toLocaleString("en-US")} note={`${mine.inRange} in range`} />
          </div>
        ) : <p className="t-empty">{short(owner)} has no position in the HYPE/HYLQ pool yet. Add liquidity to start earning.</p>)}
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Leaderboard</h2><span className="t-muted">Updated every minute</span></div>
        {pts.rows.length === 0 ? <p className="t-empty">No wallet has provided liquidity to this pool through the PositionManager yet. The first one takes rank 1.</p> : (
          <div className="t-table-wrap"><table className="t-table ranked">
            <thead><tr><th scope="col" className="t-rank">#</th><th scope="col">Wallet</th><th scope="col" className="r">Points</th><th scope="col" className="r">In-range liquidity</th><th scope="col" className="r">Positions</th></tr></thead>
            <tbody>
              {pts.rows.slice(0, 100).map((r, i) => (
                <tr key={r.owner} className={r.owner === owner ? "op-best" : undefined} style={{ "--i": Math.min(i, 14) } as React.CSSProperties}>
                  <td className="t-rank">{i + 1}</td>
                  <td><a className="t-rowlink" href={`/terminal/positions?owner=${r.owner}`}>{short(r.owner, 8, 6)}</a> <a className="t-sub" href={`${EXPLORER}/address/${r.owner}`} target="_blank" rel="noreferrer">explorer</a></td>
                  <BarCell value={r.points} max={max}>{num(r.points, 2)}</BarCell>
                  <td className="r">{usd(r.liquidityUsd)}</td>
                  <td className="r">{r.positions}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <p className="t-foot">
        How points are counted. Every full hour since the season began, each position in the HYPE/HYLQ pool that is held through Uniswap&apos;s PositionManager and has the pool price inside its range earns its dollar value at that hour&apos;s closing price, divided by 24.
        Points go to the wallet that holds the position now. Out-of-range hours earn nothing. The launchpad&apos;s own liquidity in this pool is not counted. Points are a tally kept by HYLQ from public chain data; they are not a token.
      </p>
    </>
  );
}
