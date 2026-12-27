"use client";
import { useEffect, useState } from "react";
import { saved } from "@/lib/terminal/wallet";
import type { PerpLevels } from "./PerpChart";

const TAKER_FEE = 0.00045; // Hyperliquid's base taker fee, 0.045%
const usd = (v: number) => (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 100 ? 2 : 4 });
const clean = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 16);

/** Order ticket of the Perps preview. It works the numbers out; it does not send anything. */
export function PerpTicket({ name, mark, maxLeverage, szDecimals }: { name: string; mark: number; maxLeverage: number; szDecimals: number }) {
  const [side, setSide] = useState<"long" | "short">("long");
  const [margin, setMargin] = useState("");
  const [lev, setLev] = useState(Math.min(5, maxLeverage));
  const [tp, setTp] = useState(""), [sl, setSl] = useState("");
  const [wallet, setWallet] = useState<string | null>(null);
  const [onChain, setOnChain] = useState<number | null>(null);
  const [practice, setPractice] = useState("1000");

  useEffect(() => {
    const read = () => setWallet(saved()?.address ?? null);
    read(); window.addEventListener("storage", read); window.addEventListener("focus", read);
    return () => { window.removeEventListener("storage", read); window.removeEventListener("focus", read); };
  }, []);
  useEffect(() => {
    if (!wallet) { setOnChain(null); return; }
    let stop = false;
    fetch(`/api/terminal/perps/account?address=${wallet}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!stop) setOnChain(d ? Number(d.withdrawable) || 0 : null); }).catch(() => { if (!stop) setOnChain(null); });
    return () => { stop = true; };
  }, [wallet]);

  const real = onChain !== null && onChain > 0;
  const balance = real ? onChain! : Number(practice) || 0;
  const m = Number(margin), ok = Number.isFinite(m) && m > 0;
  const notional = ok ? m * lev : 0, size = notional / mark, dir = side === "long" ? 1 : -1;
  // Isolated position, maintenance margin taken as half the initial margin at the market's highest leverage.
  const maint = 1 / (2 * maxLeverage);
  const move = Math.max(0, (1 / lev - maint) / (1 - dir * maint));
  const liq = mark * (1 - dir * move);
  const tpPx = Number(tp), slPx = Number(sl);
  const tpOk = tpPx > 0 && dir * (tpPx - mark) > 0, slOk = slPx > 0 && dir * (mark - slPx) > 0;
  const fee = notional * TAKER_FEE * 2;
  const pnl = (px: number) => dir * (px - mark) * size - fee;
  const tpPnl = ok && tpOk ? pnl(tpPx) : null, slPnl = ok && slOk ? pnl(slPx) : null;
  const slPastLiq = slOk && dir * (slPx - liq) <= 0;
  const share = (v: number) => balance > 0 ? ` · ${(v / balance * 100).toLocaleString("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" })}% of balance` : "";
  const px = (v: number) => String(Number(v.toPrecision(6)));
  // A take profit or stop loss given as return on margin: +50% at 10x is a 5% price move.
  const fromRoe = (roe: number) => px(mark * (1 + dir * roe / lev));

  useEffect(() => {
    const detail: PerpLevels = { entry: ok ? mark : undefined, tp: tpOk ? tpPx : undefined, sl: slOk ? slPx : undefined, liq: ok ? liq : undefined };
    window.dispatchEvent(new CustomEvent("hylq:perp-levels", { detail }));
  }, [ok, mark, tpOk, tpPx, slOk, slPx, liq]);

  const steps = [1, 2, 3, 5, 10, 20, 25, 40, 50].filter((s) => s <= maxLeverage);
  if (!steps.includes(maxLeverage)) steps.push(maxLeverage);
  return (
    <div className="nx-card nx-desk pp-ticket">
      <div className="nx-seg nx-tabs pp-side" role="group" aria-label="Direction">
        <button type="button" aria-pressed={side === "long"} onClick={() => { setSide("long"); setTp(""); setSl(""); }}>Long</button>
        <button type="button" aria-pressed={side === "short"} onClick={() => { setSide("short"); setTp(""); setSl(""); }}>Short</button>
      </div>
      <div className="pp-bal">
        {real ? <><span>Balance on Hyperliquid testnet</span><b>{usd(balance)}</b></> : (
          <><label htmlFor="pp-practice">Practice balance{wallet ? ", this wallet has none on Hyperliquid testnet" : ", connect a wallet to read yours"}</label><span className="pp-practice">$<input id="pp-practice" inputMode="decimal" value={practice} onChange={(e) => setPractice(clean(e.target.value))} /></span></>
        )}
      </div>
      <div className="nx-field">
        <label className="nx-label" htmlFor="pp-margin">Margin</label>
        <div className="nx-row"><input id="pp-margin" className="nx-amount" inputMode="decimal" placeholder="0" value={margin} onChange={(e) => setMargin(clean(e.target.value))} /><span className="nx-token">USDC</span></div>
        <div className="nx-sub"><span>Position {ok ? usd(notional) : "$0"}</span><span>{ok ? size.toLocaleString("en-US", { maximumFractionDigits: szDecimals }) : "0"} {name}</span></div>
        <div className="nx-seg pp-pct" role="group" aria-label="Share of balance">{[25, 50, 75, 100].map((p) => <button key={p} type="button" disabled={balance <= 0} onClick={() => setMargin(px(balance * p / 100))}>{p}%</button>)}</div>
        {ok && m > balance && <p className="pp-warn">Margin is above the balance.</p>}
      </div>
      <div className="pp-lev">
        <div className="sw-row"><span>Leverage</span><b>{lev}x</b></div>
        <input type="range" min={1} max={maxLeverage} step={1} value={lev} aria-label="Leverage" onChange={(e) => setLev(Number(e.target.value))} />
        <div className="nx-seg">{steps.map((s) => <button key={s} type="button" aria-pressed={lev === s} onClick={() => setLev(s)}>{s}x</button>)}</div>
      </div>
      <div className="pp-tpsl">
        <div>
          <label htmlFor="pp-tp">Take profit price</label>
          <input id="pp-tp" inputMode="decimal" placeholder="Optional" value={tp} onChange={(e) => setTp(clean(e.target.value))} />
          <div className="nx-seg" role="group" aria-label="Take profit as return on margin">{[25, 50, 100].map((r) => <button key={r} type="button" onClick={() => setTp(fromRoe(r / 100))}>+{r}%</button>)}</div>
          <p className={tp && !tpOk ? "pp-warn" : "pp-up"}>{tp && !tpOk ? `Must be ${side === "long" ? "above" : "below"} the entry price.` : tpPnl !== null ? `Profit ${usd(tpPnl)}${share(tpPnl)}` : "\u00a0"}</p>
        </div>
        <div>
          <label htmlFor="pp-sl">Stop loss price</label>
          <input id="pp-sl" inputMode="decimal" placeholder="Optional" value={sl} onChange={(e) => setSl(clean(e.target.value))} />
          <div className="nx-seg" role="group" aria-label="Stop loss as loss on margin">{[10, 25, 50].map((r) => <button key={r} type="button" onClick={() => setSl(fromRoe(-r / 100))}>-{r}%</button>)}</div>
          <p className={sl && (!slOk || slPastLiq) ? "pp-warn" : "pp-down"}>{sl && !slOk ? `Must be ${side === "long" ? "below" : "above"} the entry price.` : slPastLiq ? "Liquidation comes before this stop." : slPnl !== null ? `Loss ${usd(slPnl)}${share(slPnl)}` : "\u00a0"}</p>
        </div>
      </div>
      <dl className="pp-facts">
        <div><dt>Entry near</dt><dd>{usd(mark)}</dd></div>
        <div><dt>Liquidation near</dt><dd>{ok ? usd(liq) : "–"}</dd></div>
        <div><dt>Price move to liquidation</dt><dd>{(move * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%</dd></div>
        <div><dt>Reward to risk</dt><dd>{tpPnl !== null && slPnl !== null && slPnl < 0 && tpPnl > 0 ? (tpPnl / -slPnl).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " : 1" : "–"}</dd></div>
        <div><dt>Fees, open and close, 0.045% each</dt><dd>{ok ? usd(fee) : "–"}</dd></div>
      </dl>
      <button type="button" className="t-btn nx-cta" disabled>Orders open with precompiles on mainnet</button>
      <p className="pp-note">Testnet preview. The ticket shows the numbers of an order; it does not send one.</p>
    </div>
  );
}
