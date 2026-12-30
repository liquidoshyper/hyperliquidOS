import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { runIdeas } from "@/lib/terminal/ideas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Experiments · HYLQ Terminal" };

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: d }));
const usd = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : "$" + n(v, d));
const date = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "–");
const big = (v: number | null | undefined) => (v === null || v === undefined ? "–" : "$" + v.toLocaleString("en-US", { notation: v >= 1e6 ? "compact" : "standard", maximumFractionDigits: v >= 1e6 ? 2 : 0 }));
const pctOf = (part: number | null | undefined, whole: number | null | undefined) => (!part || !whole ? 0 : Math.max(0, Math.min(100, (part / whole) * 100)));

function Card({ no, title, line, wide, children }: { no: string; title: string; line: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <article className={"xp-card pz-card" + (wide ? " wide" : "")}>
      <header className="xp-top"><i>{no}</i><div><h2>{title}</h2><p>{line}</p></div><span className="xp-live">Simulated</span></header>
      {children}
    </article>
  );
}
const Stat = ({ k, v }: { k: string; v: string }) => <div><dt>{k}</dt><dd>{v}</dd></div>;
const Miss = () => <p className="xp-miss">Testnet did not answer. Reload in a moment.</p>;
/** A horizontal meter: `fill` percent of the track, with an optional mark. */
const Meter = ({ fill, tone = "mint", label }: { fill: number; tone?: "mint" | "violet"; label: string }) => (
  <div className="xp-meter" role="img" aria-label={label}><span className={tone} style={{ width: `${Math.max(fill, 1.2)}%` }} /></div>
);

export default async function IdeasPage() {
  const { dollar, lp, hlp, makers, duel } = await runIdeas();
  const height = dollar?.coreHeight ?? hlp?.coreHeight ?? null;
  const supplyUsd = dollar?.minted ?? null;
  const backed = dollar?.backingPct ?? null;
  const hedged = dollar && dollar.short !== null ? pctOf(Math.abs(dollar.short), dollar.collateral) : 0;
  const parts = hlp ? [{ k: "HLP vault", v: hlp.vaultEquity ?? 0, c: "mint" }, { k: "Perps", v: hlp.perps ?? 0, c: "violet" }, { k: "Spot USDC", v: hlp.spot ?? 0, c: "grey" }] : [];
  const total = parts.reduce((s, p) => s + p.v, 0);
  const lead = duel && duel.a !== null && duel.b !== null;

  return (
    <div className="xp">
      <header className="pz-hero">
        <nav className="pz-nav" aria-label="Lab"><a href="/terminal/lab">Precompiles</a><a href="/terminal/lab/ideas" aria-current="page">Experiments</a></nav>
        <div className="pz-head">
          <div><h1>Experiments <span className="t-badge v3">Testnet</span></h1><p>Five products that read and trade Hyperliquid from Elysium contracts.</p></div>
          <dl className="pz-stats">
            <Stat k="Contracts" v="5" />
            <Stat k="HyperCore height" v={n(height, 0)} />
            <Stat k="Orders sent" v="0" />
          </dl>
        </div>
        <AutoRefresh seconds={30} />
      </header>

      <div className="xp-grid">
        <Card no="01" title="Synthetic dollar" line="kHYPE in. Short HYPE perp against it. Backing proven every block." wide>
          {dollar ? (<div className="xp-split">
            <div className="xp-hero-num"><small>Minted</small><b>{n(dollar.minted, 0)}<em>hUSD</em></b><span>from {n(dollar.collateral)} kHYPE at {usd(dollar.oracle)}</span></div>
            <div className="xp-bars">
              <div><label><span>Backing</span><b>{backed === null ? "–" : n(backed, 1) + "%"}</b></label><Meter fill={Math.min(backed ?? 0, 150) / 1.5} label={`Backing ${n(backed, 1)} percent of supply`} /><small>{usd(supplyUsd, 0)} supply · target 100%</small></div>
              <div><label><span>Hedged</span><b>{n(hedged, 0)}%</b></label><Meter fill={hedged} tone="violet" label={`${n(hedged, 0)} percent of collateral hedged`} /><small>{n(dollar.short, 2)} HYPE short · {n(dollar.netDelta, 2)} HYPE open</small></div>
            </div>
            <dl className="xp-stats"><Stat k="Oracle" v={usd(dollar.oracle)} /><Stat k="Redeem 10 hUSD" v={dollar.redeemOk ? "Pays out" : "Refused"} /></dl>
          </div>) : <Miss />}
        </Card>

        <Card no="02" title="Auto-hedged LP" line="One click, delta neutral. Hedge sized by the live book.">
          {lp ? (<>
            <div className="xp-hero-num"><small>Hedge order now</small><b>{n(lp.fillable, 2)}<em>HYPE</em></b><span>of {n(lp.exposure, 0)} HYPE exposure</span></div>
            <div className="xp-bars"><div><label><span>Book depth within 1%</span><b>{n(pctOf(lp.fillable, lp.exposure), 1)}%</b></label><Meter fill={pctOf(lp.fillable, lp.exposure)} label="Share of the exposure the book can take now" /><small>{lp.levels ?? 0} price levels walked · the rest waits</small></div></div>
            <dl className="xp-stats"><Stat k="Best bid" v={usd(lp.best, 3)} /><Stat k="Average fill" v={usd(lp.avg, 3)} /><Stat k="Limit" v={usd(lp.worst, 3)} /></dl>
          </>) : <Miss />}
        </Card>

        <Card no="03" title="Tokenized HLP" line="A share token priced from vault equity read on chain.">
          {hlp ? (<>
            <div className="xp-hero-num"><small>Behind the token</small><b>{usd(total, 0)}</b><span>lock-up read on chain: {date(hlp.lockedUntilMs)}</span></div>
            <div className="xp-stack" role="img" aria-label="What backs the token">{parts.filter((p) => p.v > 0).map((p) => <span key={p.k} className={p.c} style={{ flexGrow: Math.max(p.v, total * 0.012) }} />)}</div>
            <ul className="xp-legend">{parts.map((p) => <li key={p.k}><i className={p.c} />{p.k}<b>{usd(p.v, 0)}</b></li>)}</ul>
          </>) : <Miss />}
        </Card>

        <Card no="04" title="Proof of liquidity" line="Makers earn per block for quotes resting near mid." wide>
          {makers.length ? (<ul className="xp-makers">{makers.map((m) => {
            const side = Math.max(m.bids ?? 0, m.asks ?? 0, 1);
            return (
              <li key={m.coin}>
                <div className="xp-mk-head"><b>{m.coin}</b><span>{m.mid ? usd(m.mid) : "no two-sided book"}</span><em>{m.inBand} of {m.seen} orders in band</em></div>
                <div className="xp-band" role="img" aria-label={`${m.coin}: ${usd(m.bids, 0)} bids and ${usd(m.asks, 0)} asks within 0.5% of mid`}>
                  <div className="l"><span className="mint" style={{ width: `${pctOf(m.bids, side)}%` }} /></div><i />
                  <div className="r"><span className="violet" style={{ width: `${pctOf(m.asks, side)}%` }} /></div>
                </div>
                <div className="xp-mk-foot"><span>Bids {usd(m.bids, 0)}</span><span>Scored {usd(m.scored, 0)}</span><span>Asks {usd(m.asks, 0)}</span></div>
              </li>
            );
          })}</ul>) : <Miss />}
        </Card>

        <Card no="05" title="Trading duels" line="Two traders, one pot. Best percentage result wins." wide>
          {duel ? (<div className="xp-duel">
            <div className="xp-side"><small>Trader A</small><b>{big(duel.a)}</b><span>starting account value</span></div>
            <div className="xp-pot"><small>Pot</small><b>0.2<em>HYPE</em></b><span>10 min · {duel.joined ? "both staked" : "stake refused"}</span></div>
            <div className="xp-side r"><small>Trader B</small><b>{big(duel.b)}</b><span>starting account value</span></div>
            <dl className="xp-stats"><Stat k="Standing" v={lead ? "0.00% vs 0.00%" : "–"} /><Stat k="Settle before time" v={duel.earlySettleRefused ? "Refused" : "Allowed"} /><Stat k="Accounts" v="Real, read on chain" /></dl>
          </div>) : <Miss />}
        </Card>
      </div>

      <p className="pz-foot">Each figure comes from the compiled contract run against live Elysium testnet state in one simulated call. Nothing is deployed.</p>
    </div>
  );
}
