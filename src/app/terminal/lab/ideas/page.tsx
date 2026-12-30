import Link from "next/link";
import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { Tile } from "@/components/terminal/parts";
import { runIdeas } from "@/lib/terminal/ideas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Precompile experiments · HYLQ Terminal" };

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: d }));
const usd = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : "$" + n(v, d));
const date = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : "–");

function Head({ no, title, note }: { no: number; title: string; note: string }) {
  return <div className="t-section-head"><h2><span className="t-muted">{no}</span> {title}</h2><span className="t-muted">{note}</span></div>;
}
const Miss = () => <p className="t-empty">The testnet did not answer this one. Reload in a moment.</p>;

export default async function IdeasPage() {
  const { dollar, lp, hlp, makers, duel } = await runIdeas();
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Precompile experiments <span className="t-badge v3">Testnet</span></h1><AutoRefresh seconds={30} /></div>
      <p className="t-lead">Five contracts that read and trade Hyperliquid from Elysium. Each number below comes from running the compiled contract against live testnet state in one simulated call. Nothing is deployed and no order is sent. <Link href="/terminal/lab">Back to the lab</Link></p>

      <section className="t-section">
        <Head no={1} title="Synthetic dollar" note="kHYPE in, short HYPE perp, backing read every block" />
        {dollar ? (<div className="t-tiles">
          <Tile label="Collateral in" value={`${n(dollar.collateral)} kHYPE`} note="test token standing in for kHYPE" />
          <Tile label="Dollars minted" value={`${n(dollar.minted)} hUSD`} note={`at oracle ${usd(dollar.oracle)}`} />
          <Tile label="Short on Hyperliquid" value={`${n(dollar.short, 4)} HYPE`} note="read from the linked account" />
          <Tile label="Unhedged" value={`${n(dollar.netDelta, 4)} HYPE`} note="the hedge call closes this gap" />
          <Tile label="Backing" value={dollar.backingPct === null ? "–" : `${n(dollar.backingPct, 1)}%`} note={`HyperCore height ${n(dollar.coreHeight, 0)}`} />
          <Tile label="Redeem 10 hUSD" value={dollar.redeemOk ? "Pays out" : "Refused"} note="simulated" />
        </div>) : <Miss />}
      </section>

      <section className="t-section">
        <Head no={2} title="Auto-hedged LP" note="Hedge sized by live book depth" />
        {lp ? (<div className="t-tiles">
          <Tile label="LP exposure" value={`${n(lp.exposure)} HYPE`} note="set by hand on testnet" />
          <Tile label="Book takes now" value={`${n(lp.fillable, 4)} HYPE`} note={`within 1% of best bid, ${lp.levels ?? 0} levels`} />
          <Tile label="Best bid" value={usd(lp.best, 4)} note="order book precompile" />
          <Tile label="Average fill" value={usd(lp.avg, 4)} note="walked level by level" />
          <Tile label="Order it would send" value={lp.fillable ? `Sell ${n(lp.fillable, 4)}` : "None"} note={lp.fillable ? `limit ${usd(lp.worst, 4)}, rest waits for depth` : "no bids inside the limit"} />
        </div>) : <Miss />}
      </section>

      <section className="t-section">
        <Head no={3} title="Tokenized HLP" note="Share price from on-chain vault equity" />
        {hlp ? (<div className="t-tiles">
          <Tile label="HLP equity" value={usd(hlp.vaultEquity)} note="a real testnet HLP deposit" />
          <Tile label="Perps equity" value={usd(hlp.perps)} note="same account" />
          <Tile label="Spot USDC" value={usd(hlp.spot)} note="same account" />
          <Tile label="Total backing" value={usd(hlp.total)} note="what one share price is computed from" />
          <Tile label="Locked until" value={date(hlp.lockedUntilMs)} note="vault lock-up, read on chain" />
        </div>) : <Miss />}
      </section>

      <section className="t-section">
        <Head no={4} title="Proof-of-liquidity rewards" note="Quotes resting within 0.5% of mid, maker = Hyperliquid's testnet vault" />
        {makers.length ? (<div className="t-table-wrap"><table className="t-table">
          <thead><tr><th scope="col">Market</th><th scope="col" className="r">Mid</th><th scope="col" className="r">Bids in band</th><th scope="col" className="r">Asks in band</th><th scope="col" className="r">Scored</th><th scope="col" className="r">Orders in band</th></tr></thead>
          <tbody>{makers.map((m) => (
            <tr key={m.coin}><td><strong>{m.coin}</strong></td><td className="r">{m.mid ? usd(m.mid) : "one-sided book"}</td><td className="r">{usd(m.bids, 0)}</td><td className="r">{usd(m.asks, 0)}</td><td className="r">{usd(m.scored, 0)}</td><td className="r">{m.inBand} of {m.seen}</td></tr>
          ))}</tbody>
        </table></div>) : <Miss />}
      </section>

      <section className="t-section">
        <Head no={5} title="Trading duels" note="Best percentage result on real accounts takes the pot" />
        {duel ? (<div className="t-tiles">
          <Tile label="Trader A starts at" value={usd(duel.a, 0)} note="account value, read on chain" />
          <Tile label="Trader B starts at" value={usd(duel.b, 0)} note="account value, read on chain" />
          <Tile label="Pot" value="0.2 HYPE" note={duel.joined ? "both stakes accepted" : "stake refused"} />
          <Tile label="Length" value="10 min" note="set by the creator" />
          <Tile label="Settle early" value={duel.earlySettleRefused ? "Refused" : "Allowed"} note="pays only after time is up" />
        </div>) : <Miss />}
      </section>
    </>
  );
}
