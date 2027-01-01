"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Analytics, Bucket, Kind } from "@/lib/terminal/analytics";

const KIND: { id: Kind; label: string }[] = [{ id: "swap", label: "Swaps" }, { id: "liquidity", label: "Liquidity" }, { id: "vault", label: "Vaults" }, { id: "perps", label: "Perps" }];
const METRICS = [{ id: "volume", label: "Volume" }, { id: "trades", label: "Trades" }, { id: "users", label: "Traders" }] as const;
type Metric = (typeof METRICS)[number]["id"];

const money = (v: number) => "$" + (v >= 1e6 ? (v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : v >= 1e4 ? (v / 1e3).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "K" : v.toLocaleString("en-US", { maximumFractionDigits: v < 100 ? 2 : 0 }));
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const total = (b: Bucket) => b.swap + b.liquidity + b.vault + b.perps;
const when = (t: number, unit: Analytics["unit"]) => new Date(t).toLocaleString("en-US", unit === "hour" ? { hour: "numeric", hour12: true, timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });
const ago = (t: number) => { const m = Math.max(1, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

/** Counts up to `value` once, on mount. Shows the final value at once when motion is reduced. */
function Count({ value, format }: { value: number; format: (v: number) => string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(value); return; }
    let raf = 0; const t0 = performance.now();
    const tick = (t: number) => { const k = Math.min(1, (t - t0) / 900); setV(value * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(v)}</>;
}

function Kpi({ label, value, before, format }: { label: string; value: number; before: number | null; format: (v: number) => string }) {
  const d = before && before > 0 ? (value - before) / before : null;
  return (
    <div className="an-kpi pz-card">
      <span>{label}</span><b><Count value={value} format={format} /></b>
      {d !== null ? <em className={d >= 0 ? "up" : "down"}>{d >= 0 ? "▲" : "▼"} {Math.abs(d * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}% <i>vs previous period</i></em> : <em><i>{before === null ? "since first record" : "no earlier period"}</i></em>}
    </div>
  );
}

export function AnalyticsBoard({ data }: { data: Analytics }) {
  const [metric, setMetric] = useState<Metric>("volume");
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const { buckets } = data;
  const value = (b: Bucket) => (metric === "volume" ? total(b) : metric === "trades" ? b.trades : b.users);
  const max = Math.max(1, ...buckets.map(value));
  const fmt = metric === "volume" ? money : int;
  const shares = KIND.map((k) => ({ ...k, v: buckets.reduce((s, b) => s + b[k.id], 0) }));
  const all = shares.reduce((s, k) => s + k.v, 0);
  const cum = useMemo(() => { let s = 0; return buckets.map((b) => (s += total(b))); }, [buckets]);
  const cmax = Math.max(1, cum[cum.length - 1] ?? 1);
  const line = cum.map((v, i) => `${i === 0 ? "M" : "L"}${(i / Math.max(1, cum.length - 1)) * 100},${40 - (v / cmax) * 38}`).join(" ");
  const pmax = Math.max(1, ...data.pairs.map((p) => p.volume));
  const active = hover === null ? null : buckets[hover];
  const idle = all === 0 && data.now.trades === 0;
  const every = Math.max(1, Math.ceil(buckets.length / 7));

  return (
    <div className="an-board">
      <div className="an-kpis">
        <Kpi label="Volume" value={data.now.volume} before={data.before ? data.before.volume : null} format={money} />
        <Kpi label="Fees to treasury" value={data.now.fees} before={data.before ? data.before.fees : null} format={money} />
        <Kpi label="Trades" value={data.now.trades} before={data.before ? data.before.trades : null} format={int} />
        <Kpi label="Traders" value={data.now.traders} before={data.before ? data.before.traders : null} format={int} />
      </div>

      <section className="an-card pz-card an-main">
        <header>
          <div><h2>{METRICS.find((m) => m.id === metric)!.label} over time</h2><p>{active ? `${when(active.t, data.unit)} · ${fmt(value(active))}` : `Per ${data.unit}, UTC`}</p></div>
          <div className="an-seg" role="group" aria-label="Metric">{METRICS.map((m) => <button key={m.id} type="button" aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>{m.label}</button>)}</div>
        </header>
        {idle ? <p className="an-none">No activity recorded in this period yet. Swaps made on HYLQ from today appear here.</p> : (<>
          <div className="an-plot" ref={wrap} onPointerLeave={() => setHover(null)}>
            <div className="an-grid" aria-hidden="true"><span>{fmt(max)}</span><span>{fmt(max / 2)}</span><span>0</span></div>
            <div className="an-cols" key={metric}>
              {buckets.map((b, i) => (
                <div key={b.t} className={"an-col" + (hover === i ? " on" : hover !== null ? " off" : "")} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} style={{ ["--i" as string]: i }}>
                  <div className="an-bar" style={{ height: `${(value(b) / max) * 100}%` }}>
                    {metric === "volume" ? KIND.map((k) => b[k.id] > 0 && <span key={k.id} className={"k-" + k.id} style={{ flexGrow: b[k.id] }} />) : <span className="k-swap" style={{ flexGrow: 1 }} />}
                  </div>
                </div>
              ))}
            </div>
            {active && hover !== null && (
              <div className="an-tip" style={{ left: `${((hover + 0.5) / buckets.length) * 100}%` }} data-side={hover > buckets.length / 2 ? "l" : "r"}>
                <b>{when(active.t, data.unit)}</b>
                {metric === "volume" ? KIND.map((k) => <span key={k.id}><i className={"k-" + k.id} />{k.label}<em>{money(active[k.id])}</em></span>) : <span>{METRICS.find((m) => m.id === metric)!.label}<em>{int(value(active))}</em></span>}
              </div>
            )}
          </div>
          <div className="an-x" aria-hidden="true">{buckets.map((b, i) => <span key={b.t}>{i % every === 0 ? when(b.t, data.unit) : ""}</span>)}</div>
          {metric === "volume" && <ul className="an-legend">{KIND.map((k) => <li key={k.id}><i className={"k-" + k.id} />{k.label}</li>)}</ul>}
        </>)}
      </section>

      <div className="an-two">
        <section className="an-card pz-card">
          <header><div><h2>Cumulative volume</h2><p>{money(cum[cum.length - 1] ?? 0)} in this period</p></div></header>
          <svg className="an-line" viewBox="0 0 100 42" preserveAspectRatio="none" role="img" aria-label={`Cumulative volume reaches ${money(cum[cum.length - 1] ?? 0)}`}>
            <defs><linearGradient id="an-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#00F5B8" stopOpacity=".28" /><stop offset="1" stopColor="#00F5B8" stopOpacity="0" /></linearGradient></defs>
            {line && <path className="area" d={`${line} L100,42 L0,42 Z`} fill="url(#an-fill)" />}
            {line && <path className="stroke" d={line} fill="none" vectorEffect="non-scaling-stroke" />}
          </svg>
        </section>
        <section className="an-card pz-card">
          <header><div><h2>By feature</h2><p>Share of volume</p></div></header>
          <ul className="an-share">{shares.map((k, i) => (
            <li key={k.id} style={{ ["--i" as string]: i }}><div><span><i className={"k-" + k.id} />{k.label}</span><b>{money(k.v)}</b><em>{all ? ((k.v / all) * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) : 0}%</em></div><div className="an-track"><span className={"k-" + k.id} style={{ width: `${all ? (k.v / all) * 100 : 0}%` }} /></div></li>
          ))}</ul>
        </section>
      </div>

      <div className="an-two">
        <section className="an-card pz-card">
          <header><div><h2>Top pairs</h2><p>Swaps through HYLQ</p></div></header>
          {data.pairs.length ? (
            <table className="an-table"><thead><tr><th scope="col">#</th><th scope="col">Pair</th><th scope="col" className="r">Volume</th><th scope="col" className="r">Trades</th></tr></thead>
              <tbody>{data.pairs.map((p, i) => (
                <tr key={p.pair} style={{ ["--i" as string]: i }}><td>{i + 1}</td><td><b>{p.pair}</b><div className="an-track"><span className="k-swap" style={{ width: `${(p.volume / pmax) * 100}%` }} /></div></td><td className="r">{money(p.volume)}</td><td className="r">{int(p.trades)}</td></tr>
              ))}</tbody></table>
          ) : <p className="an-none">No swaps recorded yet.</p>}
        </section>
        <section className="an-card pz-card">
          <header><div><h2>Latest activity</h2><p>Newest first</p></div></header>
          {data.recent.length ? (
            <table className="an-table"><thead><tr><th scope="col">Action</th><th scope="col">Wallet</th><th scope="col" className="r">Size</th><th scope="col" className="r">When</th></tr></thead>
              <tbody>{data.recent.map((r, i) => (
                <tr key={i} style={{ ["--i" as string]: i }}><td><span className="an-tag"><i className={"k-" + r.kind} />{KIND.find((k) => k.id === r.kind)!.label.replace(/s$/, "")}</span><small>{r.pair ?? ""}</small></td><td className="mono">{r.wallet.slice(0, 6)}…{r.wallet.slice(-4)}</td><td className="r">{money(r.usd)}</td><td className="r">{ago(r.at)}</td></tr>
              ))}</tbody></table>
          ) : <p className="an-none">Nothing recorded yet.</p>}
        </section>
      </div>
    </div>
  );
}
