import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { PairName, Tile } from "@/components/terminal/parts";
import { feeLabel } from "@/lib/terminal/format";
import { getBriefing, RULES, type Signal, type SignalKind, WATCH_MIN_TVL } from "@/lib/terminal/intelligence";

export const dynamic = "force-dynamic";
export const metadata = { title: "Intelligence · HYLQ Terminal" };

const GROUPS: { kinds: SignalKind[]; title: string; lead: string; tone: string }[] = [
  { kinds: ["volume_spike"], title: "Volume spikes", lead: `Pools trading at least ${RULES.spike}x their own daily average of the week before.`, tone: "hot" },
  { kinds: ["price_up", "price_down"], title: "Large price moves", lead: `Pool price changed by ${RULES.priceMove * 100}% or more in 24 hours.`, tone: "move" },
  { kinds: ["new_active"], title: "New pools with traction", lead: `Created in the last ${RULES.newHours} hours with ${RULES.newSwaps}+ swaps in 24 hours.`, tone: "new" },
  { kinds: ["fee_rate"], title: "Fee earners", lead: "Fees paid to LPs in the last 24 hours, relative to the pool's liquidity. A past figure, not a forecast.", tone: "fee" },
  { kinds: ["volume_drop"], title: "Going quiet", lead: `Pools whose trading fell to ${RULES.drop * 100}% or less of their usual daily volume.`, tone: "cold" },
];
const TAG: Record<SignalKind, string> = { volume_spike: "Volume spike", volume_drop: "Quiet", price_up: "Price up", price_down: "Price down", new_active: "New", fee_rate: "Fees" };

function change(now: number, before: number): string {
  if (before <= 0) return "no earlier figure";
  const d = now / before - 1;
  return `${d >= 0 ? "+" : ""}${(d * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}% vs the 24h before`;
}

function Card({ s, i }: { s: Signal; i: number }) {
  return (
    <a className={`iq-card ${s.kind}`} href={`/terminal/pools/${s.poolId}`} style={{ "--i": Math.min(i, 11) } as React.CSSProperties}>
      <div className="iq-top"><span className="iq-tag">{TAG[s.kind]}</span><span className={`t-badge ${s.protocol}`}>{s.protocol}</span><span className="iq-fee">{feeLabel(s.fee)}</span></div>
      <div className="iq-pair"><PairName pool={s} /></div>
      <p className="iq-head">{s.headline}</p>
      <dl>{s.factors.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
    </a>
  );
}

export default async function IntelligencePage() {
  const b = await getBriefing();
  const groups = GROUPS.map((g) => ({ ...g, items: b.signals.filter((s) => g.kinds.includes(s.kind)).slice(0, 9) }));
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Intelligence</h1><AutoRefresh seconds={30} /></div>
      <p className="t-lead">What changed on Elysium&apos;s Uniswap pools in the last 24 hours, found by fixed rules over indexed chain data. Each card shows the numbers behind it.</p>
      <div className="t-tiles">
        <Tile label="Swaps 24h" value={b.swaps24h.toLocaleString("en-US")} note={change(b.swaps24h, b.swapsPrev24h)} />
        <Tile label="New pools 24h" value={b.newPools24h.toLocaleString("en-US")} note={change(b.newPools24h, b.newPoolsPrev24h)} />
        <Tile label="Pools traded 24h" value={b.activePools24h.toLocaleString("en-US")} />
        <Tile label="Signals now" value={b.signals.length.toLocaleString("en-US")} note={`across ${b.watched.toLocaleString("en-US")} watched pools`} />
      </div>
      {b.signals.length === 0 && <p className="t-empty">No pool crosses a rule right now. Signals appear here as trading changes.</p>}
      {groups.filter((g) => g.items.length > 0).map((g) => (
        <section key={g.title} className="t-section">
          <div className="t-section-head"><h2>{g.title}</h2><span className="t-muted">{g.lead}</span></div>
          <div className="iq-grid">{g.items.map((s, i) => <Card key={s.kind + s.poolId} s={s} i={i} />)}</div>
        </section>
      ))}
      <p className="t-foot">
        Watched pools are those with at least ${WATCH_MIN_TVL.toLocaleString("en-US")} of reference-side liquidity (up to 600, largest first). Volume comparisons use each pool&apos;s own token volume, so they do not depend on a USD price.
        Price moves are read from the pool&apos;s hourly closing price. Signals describe what happened; they are not advice and do not predict prices or returns.
      </p>
    </>
  );
}
