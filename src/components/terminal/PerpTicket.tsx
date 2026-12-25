"use client";
import { useState } from "react";

const TAKER_FEE = 0.00045; // Hyperliquid's base taker fee, 0.045%

/** Order ticket of the Perps preview. It works the numbers out; it does not send anything. */
export function PerpTicket({ name, mark, maxLeverage, szDecimals }: { name: string; mark: number; maxLeverage: number; szDecimals: number }) {
  const [side, setSide] = useState<"long" | "short">("long");
  const [margin, setMargin] = useState("");
  const [lev, setLev] = useState(Math.min(5, maxLeverage));
  const m = Number(margin);
  const ok = Number.isFinite(m) && m > 0;
  const notional = ok ? m * lev : 0;
  const size = notional / mark;
  // Isolated position, maintenance margin taken as half the initial margin at the market's highest leverage.
  const maint = 1 / (2 * maxLeverage);
  const move = Math.max(0, (1 / lev - maint) / (1 - (side === "long" ? maint : -maint)));
  const liq = side === "long" ? mark * (1 - move) : mark * (1 + move);
  const usd = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 2 : 4 });
  const steps = [1, 2, 3, 5, 10, 20, 25, 40, 50].filter((s) => s <= maxLeverage);
  if (!steps.includes(maxLeverage)) steps.push(maxLeverage);
  return (
    <div className="nx-card nx-desk pp-ticket">
      <div className="nx-seg nx-tabs pp-side" role="group" aria-label="Direction">
        <button type="button" aria-pressed={side === "long"} onClick={() => setSide("long")}>Long</button>
        <button type="button" aria-pressed={side === "short"} onClick={() => setSide("short")}>Short</button>
      </div>
      <div className="nx-field">
        <label className="nx-label" htmlFor="pp-margin">Margin</label>
        <div className="nx-row"><input id="pp-margin" className="nx-amount" inputMode="decimal" placeholder="0" value={margin} maxLength={14} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="nx-token">USDC</span></div>
        <div className="nx-sub"><span>Position {ok ? usd(notional) : "$0"}</span><span>{ok ? size.toLocaleString("en-US", { maximumFractionDigits: szDecimals }) : "0"} {name}</span></div>
      </div>
      <div className="pp-lev">
        <div className="sw-row"><span>Leverage</span><b>{lev}x</b></div>
        <input type="range" min={1} max={maxLeverage} step={1} value={lev} aria-label="Leverage" onChange={(e) => setLev(Number(e.target.value))} />
        <div className="nx-seg">{steps.map((s) => <button key={s} type="button" aria-pressed={lev === s} onClick={() => setLev(s)}>{s}x</button>)}</div>
      </div>
      <dl className="pp-facts">
        <div><dt>Entry near</dt><dd>{usd(mark)}</dd></div>
        <div><dt>Liquidation near</dt><dd>{ok ? usd(liq) : "–"}</dd></div>
        <div><dt>Price move to liquidation</dt><dd>{(move * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%</dd></div>
        <div><dt>Taker fee, 0.045%</dt><dd>{ok ? usd(notional * TAKER_FEE) : "–"}</dd></div>
        <div><dt>Highest leverage here</dt><dd>{maxLeverage}x</dd></div>
      </dl>
      <button type="button" className="t-btn nx-cta" disabled>Orders open with precompiles on mainnet</button>
      <p className="pp-note">Testnet preview. The ticket shows the numbers of an order; it does not send one.</p>
    </div>
  );
}
