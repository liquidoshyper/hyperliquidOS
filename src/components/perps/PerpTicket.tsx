"use client";
import { useEffect, useState } from "react";
import { placeOrder, reason } from "@/lib/perps/hl";
import { connect, refresh, usd, usePerps } from "@/lib/perps/store";
import type { PerpLevels } from "@/components/terminal/PerpChart";
import { useEnable } from "./PerpsAccountBar";

const TAKER_FEE = 0.00045; // Hyperliquid's base taker fee, 0.045%
const clean = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 16);
const px6 = (v: number) => String(Number(v.toPrecision(6)));

/** Order ticket. Orders go straight to Hyperliquid, signed by the trading key in this browser. */
export function PerpTicket({ name, index, mark: mark0, maxLeverage, szDecimals, isolatedOnly }: { name: string; index: number; mark: number; maxLeverage: number; szDecimals: number; isolatedOnly: boolean }) {
  const { user, account, ready, loaded, mids } = usePerps();
  const { enable, busy: enabling, err: enableErr } = useEnable();
  const [side, setSide] = useState<"long" | "short">("long");
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [limit, setLimit] = useState("");
  const [margin, setMargin] = useState("");
  const [lev, setLev] = useState(Math.min(5, maxLeverage));
  const [cross, setCross] = useState(!isolatedOnly);
  const [tp, setTp] = useState(""), [sl, setSl] = useState("");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const mark = mids[name] ?? mark0;
  const entry = kind === "limit" && Number(limit) > 0 ? Number(limit) : mark;
  const free = account?.free ?? 0;
  const m = Number(margin), ok = Number.isFinite(m) && m > 0;
  const notional = ok ? m * lev : 0, size = notional / entry, dir = side === "long" ? 1 : -1;
  const maint = 1 / (2 * maxLeverage);
  const move = Math.max(0, (1 / lev - maint) / (1 - dir * maint));
  const liq = entry * (1 - dir * move);
  const tpPx = Number(tp), slPx = Number(sl);
  const tpOk = tpPx > 0 && dir * (tpPx - entry) > 0, slOk = slPx > 0 && dir * (entry - slPx) > 0;
  const fee = notional * TAKER_FEE * 2;
  const pnl = (p: number) => dir * (p - entry) * size - fee;
  const tpPnl = ok && tpOk ? pnl(tpPx) : null, slPnl = ok && slOk ? pnl(slPx) : null;
  const slPastLiq = slOk && dir * (slPx - liq) <= 0;
  const share = (v: number) => free > 0 ? ` · ${(v / free * 100).toLocaleString("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" })}%` : "";
  const fromRoe = (roe: number) => px6(entry * (1 + dir * roe / lev));

  useEffect(() => {
    const detail: PerpLevels = { entry: ok ? entry : undefined, tp: tpOk ? tpPx : undefined, sl: slOk ? slPx : undefined, liq: ok ? liq : undefined };
    window.dispatchEvent(new CustomEvent("hylq:perp-levels", { detail }));
  }, [ok, entry, tpOk, tpPx, slOk, slPx, liq]);

  const funded = !!account && (account.value > 0 || account.spotUsdc > 0 || account.spotHype > 0);
  const problem = !ok ? "Enter margin" : notional < 10 ? "Minimum order is $10" : m > free ? "Not enough free margin" : (tp && !tpOk) || (sl && !slOk) ? "Check take profit and stop loss" : kind === "limit" && !(Number(limit) > 0) ? "Enter a limit price" : "";

  async function submit() {
    if (!user) return;
    setBusy(true); setMsg(null);
    try {
      const text = await placeOrder(user, { market: { index, name, szDecimals }, buy: side === "long", size, mark, limit: kind === "limit" ? Number(limit) : undefined, leverage: lev, cross, tp: tpOk ? tpPx : undefined, sl: slOk ? slPx : undefined });
      setMsg({ ok: true, text }); setMargin(""); setTp(""); setSl("");
      await refresh();
    } catch (e) { setMsg({ ok: false, text: reason(e) }); }
    finally { setBusy(false); }
  }

  const steps = [1, 2, 3, 5, 10, 20, 25, 40, 50].filter((s) => s <= maxLeverage);
  if (!steps.includes(maxLeverage)) steps.push(maxLeverage);
  return (
    <div className={`nx-card pz-card nx-desk pp-ticket ${side}`}>
      <div className="nx-seg nx-tabs pp-side" role="group" aria-label="Direction">
        <button type="button" aria-pressed={side === "long"} onClick={() => { setSide("long"); setTp(""); setSl(""); }}>Long</button>
        <button type="button" aria-pressed={side === "short"} onClick={() => { setSide("short"); setTp(""); setSl(""); }}>Short</button>
      </div>
      <div className="pp-kind">
        <div className="nx-seg" role="group" aria-label="Order type">
          <button type="button" aria-pressed={kind === "market"} onClick={() => setKind("market")}>Market</button>
          <button type="button" aria-pressed={kind === "limit"} onClick={() => { setKind("limit"); if (!limit) setLimit(px6(mark)); }}>Limit</button>
        </div>
        <div className="nx-seg" role="group" aria-label="Margin mode">
          <button type="button" aria-pressed={cross} disabled={isolatedOnly} onClick={() => setCross(true)}>Cross</button>
          <button type="button" aria-pressed={!cross} onClick={() => setCross(false)}>Isolated</button>
        </div>
      </div>
      {kind === "limit" && (
        <div className="pp-limit"><label htmlFor="pp-limit">Limit price</label><input id="pp-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(clean(e.target.value))} /></div>
      )}
      <div className="nx-field">
        <div className="pp-bal"><label className="nx-label" htmlFor="pp-margin">Margin</label><span>Free <b>{account ? usd(free, 2) : "–"}</b></span></div>
        <div className="nx-row"><input id="pp-margin" className="nx-amount" inputMode="decimal" placeholder="0" value={margin} onChange={(e) => setMargin(clean(e.target.value))} /><span className="nx-token">USDC</span></div>
        <div className="nx-sub"><span>Position {ok ? usd(notional, 2) : "$0"}</span><span>{ok ? size.toLocaleString("en-US", { maximumFractionDigits: szDecimals }) : "0"} {name}</span></div>
        <div className="nx-seg pp-pct" role="group" aria-label="Share of free margin">{[25, 50, 75, 100].map((p) => <button key={p} type="button" disabled={free <= 0} onClick={() => setMargin(String(Math.floor(free * p) / 100))}>{p}%</button>)}</div>
      </div>
      <div className="pp-lev">
        <div className="sw-row"><span>Leverage</span><b>{lev}x</b></div>
        <input type="range" min={1} max={maxLeverage} step={1} value={lev} aria-label="Leverage" onChange={(e) => setLev(Number(e.target.value))} />
        <div className="nx-seg">{steps.map((s) => <button key={s} type="button" aria-pressed={lev === s} onClick={() => setLev(s)}>{s}x</button>)}</div>
      </div>
      <div className="pp-tpsl">
        <div>
          <label htmlFor="pp-tp">Take profit</label>
          <input id="pp-tp" inputMode="decimal" placeholder="Price" value={tp} onChange={(e) => setTp(clean(e.target.value))} />
          <div className="nx-seg" role="group" aria-label="Take profit as return on margin">{[25, 50, 100].map((r) => <button key={r} type="button" onClick={() => setTp(fromRoe(r / 100))}>+{r}%</button>)}</div>
          <p className={tp && !tpOk ? "pp-warn" : "pp-up"}>{tp && !tpOk ? `Must be ${side === "long" ? "above" : "below"} entry.` : tpPnl !== null ? `${usd(tpPnl, 2)}${share(tpPnl)}` : "\u00a0"}</p>
        </div>
        <div>
          <label htmlFor="pp-sl">Stop loss</label>
          <input id="pp-sl" inputMode="decimal" placeholder="Price" value={sl} onChange={(e) => setSl(clean(e.target.value))} />
          <div className="nx-seg" role="group" aria-label="Stop loss as loss on margin">{[10, 25, 50].map((r) => <button key={r} type="button" onClick={() => setSl(fromRoe(-r / 100))}>-{r}%</button>)}</div>
          <p className={sl && (!slOk || slPastLiq) ? "pp-warn" : "pp-down"}>{sl && !slOk ? `Must be ${side === "long" ? "below" : "above"} entry.` : slPastLiq ? "Liquidation comes first." : slPnl !== null ? `${usd(slPnl, 2)}${share(slPnl)}` : "\u00a0"}</p>
        </div>
      </div>
      <dl className="pp-facts">
        <div><dt>Entry</dt><dd>{usd(entry)}</dd></div>
        <div><dt>Liquidation, estimate</dt><dd>{ok ? usd(liq) : "–"}</dd></div>
        <div><dt>Fees, open and close</dt><dd>{ok ? usd(fee, 2) : "–"}</dd></div>
      </dl>
      {!user ? <button type="button" className="t-btn nx-cta" onClick={() => connect().catch((e) => setMsg({ ok: false, text: reason(e) }))}>Connect wallet</button>
        : !loaded ? <button type="button" className="t-btn nx-cta" disabled>Loading account</button>
        : !funded ? <a className="t-btn nx-cta pz-link" href="/terminal/perps/fund">Fund account</a>
        : !ready ? <button type="button" className="t-btn nx-cta" disabled={enabling} onClick={enable}>{enabling ? "Check your wallet" : "Enable trading"}</button>
        : <button type="button" className={`t-btn nx-cta pp-go ${side}`} disabled={busy || !!problem} onClick={submit}>{busy ? "Sending" : problem || `${side === "long" ? "Long" : "Short"} ${size.toLocaleString("en-US", { maximumFractionDigits: szDecimals })} ${name}`}</button>}
      {(msg || enableErr) && <p className={msg?.ok ? "pz-ok" : "pz-err"} role="status">{msg?.text ?? enableErr}</p>}
    </div>
  );
}
