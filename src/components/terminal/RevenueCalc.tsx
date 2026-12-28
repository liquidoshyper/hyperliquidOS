"use client";
import { useState } from "react";

type Part = { key: string; pct: number; name: string; color: string };
const usd = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: v >= 1000 ? 0 : 2 });
const STEPS = [100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];

/** Works out where the fee on a given swap volume goes. An illustration, not a forecast. */
export function RevenueCalc({ split, feeBips }: { split: Part[]; feeBips: number }) {
  const [text, setText] = useState("1000000");
  const volume = Math.min(Number(text) || 0, 1e12), revenue = volume * feeBips / 10_000;
  return (
    <div className="tk-calc">
      <div className="tk-calc-in">
        <label htmlFor="tk-vol">Swap volume through the Terminal, per month</label>
        <div className="nx-row"><span className="tk-cur">$</span><input id="tk-vol" className="nx-amount" inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, "").slice(0, 13))} /></div>
        <div className="nx-seg" role="group" aria-label="Example volumes">{STEPS.map((s) => <button key={s} type="button" aria-pressed={volume === s} onClick={() => setText(String(s))}>{usd(s).replace(",000,000", "M").replace(",000", "K")}</button>)}</div>
      </div>
      <div className="tk-calc-out" aria-live="polite">
        <div className="tk-calc-rev"><span>Platform revenue at {feeBips / 100}% per swap</span><b>{usd(revenue)}</b></div>
        <ul>{split.map((p) => <li key={p.key}><i style={{ background: p.color }} aria-hidden="true" /><span>{p.name}, {p.pct}%</span><b>{usd(revenue * p.pct / 100)}</b></li>)}</ul>
      </div>
      <p className="tk-fine">An illustration of the split on swap fees alone. It is not a forecast of volume, of the token&apos;s price or of what a holder receives.</p>
    </div>
  );
}
