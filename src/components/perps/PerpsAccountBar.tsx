"use client";
import { useState } from "react";
import { enableTrading, reason } from "@/lib/perps/hl";
import { connect, refresh, usd, usePerps } from "@/lib/perps/store";

/** Enables trading for the connected wallet: one signature that allows a trading key kept in this browser. */
export function useEnable() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function enable() {
    setBusy(true); setErr("");
    try { const { eth, from } = await connect(); await enableTrading(eth, from); await refresh(); }
    catch (e) { setErr(reason(e)); }
    finally { setBusy(false); }
  }
  return { enable, busy, err };
}

/** The connected account on Hyperliquid at a glance, with the one next thing to do. */
export function PerpsAccountBar() {
  const { user, account, ready, loaded } = usePerps();
  const { enable, busy, err } = useEnable();
  const [cerr, setCerr] = useState("");
  const pnl = account?.positions.reduce((s, p) => s + p.pnl, 0) ?? 0;
  const funded = !!account && (account.value > 0 || account.spotUsdc > 0 || account.spotHype > 0);
  return (
    <div className="pz-acct" aria-live="polite">
      <dl>
        <div><dt>Account value</dt><dd>{account ? usd(account.value, 2) : "–"}</dd></div>
        <div><dt>Free margin</dt><dd>{account ? usd(account.free, 2) : "–"}</dd></div>
        <div><dt>Open PnL</dt><dd className={pnl < 0 ? "pp-down" : pnl > 0 ? "pp-up" : undefined}>{account ? usd(pnl, 2) : "–"}</dd></div>
      </dl>
      {!user ? <button type="button" className="pz-btn" onClick={() => { setCerr(""); connect().catch((e) => setCerr(reason(e))); }}>Connect wallet</button>
        : !loaded ? <span className="pz-chip">Loading</span>
        : !funded ? <a className="pz-btn" href="/terminal/perps/fund">Fund account</a>
        : !ready ? <button type="button" className="pz-btn" disabled={busy} onClick={enable}>{busy ? "Check your wallet" : "Enable trading"}</button>
        : <span className="pz-chip on">Trading enabled</span>}
      {(err || cerr) && <p className="pz-err" role="alert">{err || cerr}</p>}
    </div>
  );
}
