"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Quote = { instrument: string; expiry: number; days: number; strike: number; strikePct: number; askUsd: number; size: number; premiumUsd: number; premiumPct: number; delta: number | null };
type Answer = { ok: true; currency: string; listed: boolean; spot: number | null; exposureUsd: number; quotes: Quote[] } | { ok: false; error: string };

const money = (v: number) => "$" + v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2, minimumFractionDigits: v >= 100 ? 0 : 2 });
const pct = (v: number) => (v * 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "%";
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * What a protective put on Hypercall would cost for the volatile side of an LP position.
 * Read only. HYPE is asked for first; until Hypercall lists it the same dollar exposure is priced on BTC or ETH.
 */
export function HedgeQuote({ asset, exposureUsd }: { asset: "HYPE" | "BTC" | "ETH"; exposureUsd: number }) {
  const [open, setOpen] = useState(false);
  const [currency, setCurrency] = useState<"HYPE" | "BTC" | "ETH">(asset);
  const [hypeListed, setHypeListed] = useState<boolean | null>(null);
  const [data, setData] = useState<Answer | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setData(null);
    fetch(`/api/terminal/hedge?currency=${currency}&exposure=${exposureUsd.toFixed(2)}`)
      .then((r) => r.json() as Promise<Answer>)
      .then((a) => {
        if (!live) return;
        if (currency === "HYPE") {
          const has = a.ok && a.quotes.length > 0;
          setHypeListed(has);
          if (!has) { setCurrency("BTC"); return; }
        }
        setData(a);
      })
      .catch(() => live && setData({ ok: false, error: "Hypercall did not answer. Try again in a moment." }));
    return () => { live = false; };
  }, [open, currency, exposureUsd]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const button = <button type="button" className="t-btn ghost hq-open" onClick={() => setOpen(true)}>Hedge quote</button>;
  if (!open) return button;
  const example = currency !== asset;
  // Opens over the page, so the position row keeps its height.
  return <>{button}{createPortal(
    <div className="hq-back" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
    <div className="hq" role="dialog" aria-modal="true" aria-label="Hedge quote from Hypercall">
      <div className="hq-head">
        <b>Hedge quote</b><span className="t-badge">indicative</span>
        <button type="button" className="hq-x" onClick={() => setOpen(false)} aria-label="Close hedge quote">×</button>
      </div>
      <p className="hq-lead">Indicative cost of a put option on Hypercall that pays out if the price falls, sized to the {money(exposureUsd)} of {asset} this position holds now.</p>
      {hypeListed === false && (
        <p className="hq-note">HYPE quotes will show here once HYPE options are available on Hypercall. Until then the table prices the same dollar amount on
          {" "}{(["BTC", "ETH"] as const).map((c) => <button key={c} type="button" className={`hq-tab${currency === c ? " on" : ""}`} onClick={() => setCurrency(c)}>{c}</button>)} as an example of the view.</p>
      )}
      {data === null ? <p className="hq-wait">Reading quotes…</p> : !data.ok ? <p className="hq-wait">{data.error}</p> : data.quotes.length === 0 ? <p className="hq-wait">No put is quoted for {data.currency} right now.</p> : (
        <>
          <div className="hq-spot">{data.currency} at {money(data.spot ?? 0)}{example ? " · example underlying" : ""}</div>
          <div className="hq-grid" role="table" aria-label={`Put quotes on ${data.currency}`}>
            <div className="hq-row hq-h" role="row"><span role="columnheader">Expires</span><span role="columnheader">Pays below</span><span role="columnheader" className="r">Indicative cost</span><span role="columnheader" className="r">Of exposure</span></div>
            {data.quotes.map((q) => (
              <div className="hq-row" role="row" key={q.instrument} title={q.instrument}>
                <span role="cell">{day(q.expiry)}<i> {q.days}d</i></span>
                <span role="cell">{money(q.strike)}<i> {pct(q.strikePct - 1)}</i></span>
                <span role="cell" className="r">{money(q.premiumUsd)}</span>
                <span role="cell" className="r">{pct(q.premiumPct)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="hq-foot">Indicative ask prices from <a href="https://hypercall.xyz" target="_blank" rel="noreferrer">Hypercall</a> on HyperEVM, refreshed every 30 seconds. Quotes only: no order is placed from HYLQ. A position&apos;s exposure changes as the pool price moves.</p>
    </div>
    </div>, document.body)}</>;
}
