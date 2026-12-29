"use client";
import { useState } from "react";
import { cancelOrder, closePosition, reason, setPositionTrigger, type Position } from "@/lib/perps/hl";
import { refresh, usd, usePerps } from "@/lib/perps/store";

/** Open positions and resting orders of the connected account, with close, take profit, stop loss and cancel. */
export function PerpPositions() {
  const { user, account, ready, markets, mids } = usePerps();
  const [tab, setTab] = useState<"positions" | "orders">("positions");
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const [edit, setEdit] = useState<string | null>(null), [tp, setTp] = useState(""), [sl, setSl] = useState("");
  const positions = account?.positions ?? [], orders = account?.orders ?? [];

  async function run(key: string, f: () => Promise<unknown>) {
    setBusy(key); setErr("");
    try { await f(); await refresh(); }
    catch (e) { setErr(reason(e)); }
    finally { setBusy(""); }
  }
  const markOf = (p: Position) => mids[p.coin] ?? (p.size !== 0 ? p.value / Math.abs(p.size) : p.entry);

  return (
    <section className="nx-card pz-card pz-pos" aria-label="Your positions and orders">
      <div className="pz-pos-head">
        <div className="nx-seg" role="group" aria-label="View">
          <button type="button" aria-pressed={tab === "positions"} onClick={() => setTab("positions")}>Positions {positions.length ? <em>{positions.length}</em> : null}</button>
          <button type="button" aria-pressed={tab === "orders"} onClick={() => setTab("orders")}>Orders {orders.length ? <em>{orders.length}</em> : null}</button>
        </div>
        {err && <p className="pz-err" role="alert">{err}</p>}
      </div>
      {tab === "positions" ? (
        positions.length === 0 ? <p className="pz-empty">{user ? "No open positions." : "Connect a wallet to see your positions."}</p> : (
          <ul className="pz-rows">
            {positions.map((p) => {
              const mk = markets[p.coin], mark = markOf(p), long = p.size > 0;
              return (
                <li key={p.coin}>
                  <div className="pz-row">
                    <a className="pz-coin" href={`/terminal/perps/${encodeURIComponent(p.coin)}`}><b>{p.coin}</b><span className={long ? "pp-up" : "pp-down"}>{long ? "Long" : "Short"} {p.leverage}x</span></a>
                    <dl>
                      <div><dt>Size</dt><dd>{Math.abs(p.size).toLocaleString("en-US", { maximumFractionDigits: 6 })}<small>{usd(p.value, 2)}</small></dd></div>
                      <div><dt>Entry</dt><dd>{usd(p.entry)}</dd></div>
                      <div><dt>Mark</dt><dd>{usd(mark)}</dd></div>
                      <div><dt>Liquidation</dt><dd>{p.liq === null ? "–" : usd(p.liq)}</dd></div>
                      <div><dt>PnL</dt><dd className={p.pnl < 0 ? "pp-down" : "pp-up"}>{usd(p.pnl, 2)}<small>{(p.roe * 100).toLocaleString("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" })}%</small></dd></div>
                    </dl>
                    <div className="pz-acts">
                      <button type="button" className="pz-mini" disabled={!ready || !mk} onClick={() => { setEdit(edit === p.coin ? null : p.coin); setTp(""); setSl(""); }}>TP / SL</button>
                      <button type="button" className="pz-mini strong" disabled={!ready || !mk || !!busy} onClick={() => run("close" + p.coin, () => closePosition(user!, mk, p, mark))}>{busy === "close" + p.coin ? "Closing" : "Close"}</button>
                    </div>
                  </div>
                  {edit === p.coin && mk && (
                    <div className="pz-edit">
                      <label>Take profit<input inputMode="decimal" placeholder="Price" value={tp} onChange={(e) => setTp(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
                      <label>Stop loss<input inputMode="decimal" placeholder="Price" value={sl} onChange={(e) => setSl(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
                      <button type="button" className="pz-mini strong" disabled={!!busy || !(Number(tp) > 0 || Number(sl) > 0)} onClick={() => run("tpsl" + p.coin, async () => {
                        const t = Number(tp), s = Number(sl), d = long ? 1 : -1;
                        if (t > 0 && d * (t - mark) <= 0) throw new Error(`Take profit must be ${long ? "above" : "below"} the mark price.`);
                        if (s > 0 && d * (mark - s) <= 0) throw new Error(`Stop loss must be ${long ? "below" : "above"} the mark price.`);
                        if (t > 0) await setPositionTrigger(user!, mk, p, t, "tp");
                        if (s > 0) await setPositionTrigger(user!, mk, p, s, "sl");
                        setEdit(null);
                      })}>{busy === "tpsl" + p.coin ? "Saving" : "Save"}</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : orders.length === 0 ? <p className="pz-empty">{user ? "No resting orders." : "Connect a wallet to see your orders."}</p> : (
        <ul className="pz-rows">
          {orders.map((o) => {
            const mk = markets[o.coin];
            return (
              <li key={o.oid}>
                <div className="pz-row">
                  <a className="pz-coin" href={`/terminal/perps/${encodeURIComponent(o.coin)}`}><b>{o.coin}</b><span className={o.side === "buy" ? "pp-up" : "pp-down"}>{o.side === "buy" ? "Buy" : "Sell"}</span></a>
                  <dl>
                    <div><dt>Type</dt><dd>{o.type}</dd></div>
                    <div><dt>{o.trigger !== null ? "Trigger" : "Price"}</dt><dd>{usd(o.trigger ?? o.px)}</dd></div>
                    <div><dt>Size</dt><dd>{o.size > 0 ? o.size.toLocaleString("en-US", { maximumFractionDigits: 6 }) : "Whole position"}</dd></div>
                  </dl>
                  <div className="pz-acts"><button type="button" className="pz-mini" disabled={!ready || !mk || !!busy} onClick={() => run("cancel" + o.oid, () => cancelOrder(user!, mk, o.oid))}>{busy === "cancel" + o.oid ? "Cancelling" : "Cancel"}</button></div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
