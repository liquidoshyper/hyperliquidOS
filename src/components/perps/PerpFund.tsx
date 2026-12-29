"use client";
import { useEffect, useState } from "react";
import { depositHype, hyperEvmHype, moveUsdc, reason, sellHype } from "@/lib/perps/hl";
import { connect, refresh, usd, usePerps } from "@/lib/perps/store";
import { useEnable } from "./PerpsAccountBar";

const clean = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 16);
const hype = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 4 });

/** The road from HYPE on Elysium to USDC margin on Hyperliquid, one step per row, for the connected account. */
export function PerpFund() {
  const { user, account, ready, loaded } = usePerps();
  const { enable, busy: enabling, err: enableErr } = useEnable();
  const [evm, setEvm] = useState<number | null>(null);
  const [send, setSend] = useState(""), [sell, setSell] = useState(""), [move, setMove] = useState("");
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!user) { setEvm(null); return; }
    let stop = false;
    const load = () => hyperEvmHype(user).then((v) => { if (!stop) setEvm(v); }).catch(() => undefined);
    load();
    const id = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 8000);
    return () => { stop = true; window.clearInterval(id); };
  }, [user]);

  async function run(key: string, done: string, f: () => Promise<unknown>) {
    setBusy(key); setMsg(null);
    try { await f(); setMsg({ ok: true, text: done }); await refresh(); }
    catch (e) { setMsg({ ok: false, text: reason(e) }); }
    finally { setBusy(""); }
  }
  const spotHype = account?.spotHype ?? 0, spotUsdc = account?.spotUsdc ?? 0;
  // A little HYPE stays on HyperEVM to pay for the transfer itself.
  const sendMax = evm === null ? 0 : Math.max(0, Math.floor((evm - 0.002) * 1e4) / 1e4);
  const exists = !!account && (account.value > 0 || spotUsdc > 0 || spotHype > 0);

  if (!user) return (
    <div className="nx-card pz-card pz-fund pz-center">
      <h2>Fund your trading account</h2>
      <p>Connect the wallet you will trade from.</p>
      <button type="button" className="t-btn nx-cta" onClick={() => connect().catch((e) => setMsg({ ok: false, text: reason(e) }))}>Connect wallet</button>
      {msg && <p className="pz-err" role="alert">{msg.text}</p>}
    </div>
  );
  return (
    <div className="nx-card pz-card pz-fund">
      <div className="pz-fund-top">
        <div><span>Trading account</span><b title={user}>{user.slice(0, 6)}…{user.slice(-4)}</b></div>
        <div><span>Ready to trade</span><b className="pz-big">{account ? usd(account.free, 2) : "–"}</b></div>
      </div>
      <ol className="pz-steps">
        <li>
          <i>1</i>
          <div><b>Bridge HYPE from Elysium</b><span>About 24 hours. Elysium&apos;s own bridge.</span></div>
          <a className="pz-mini" href="https://elysium.kinetiq.xyz/bridge" target="_blank" rel="noreferrer">Open bridge</a>
        </li>
        <li>
          <i>2</i>
          <div><b>Send to Hyperliquid</b><span>On HyperEVM: {evm === null ? "–" : hype(evm)} HYPE</span></div>
          <div className="pz-do">
            <input inputMode="decimal" aria-label="HYPE to send" placeholder={hype(sendMax)} value={send} onChange={(e) => setSend(clean(e.target.value))} />
            <button type="button" className="pz-mini strong" disabled={!!busy || !((Number(send) || sendMax) > 0)} onClick={() => run("send", "Sent. It shows here within a minute.", async () => { const { eth, from } = await connect(); await depositHype(eth, from, Number(send) || sendMax); setSend(""); })}>{busy === "send" ? "Check wallet" : "Send"}</button>
          </div>
        </li>
        <li>
          <i>3</i>
          <div><b>Sell HYPE for USDC</b><span>On Hyperliquid: {account ? hype(spotHype) : "–"} HYPE</span></div>
          <div className="pz-do">
            {!ready ? <button type="button" className="pz-mini strong" disabled={enabling || !loaded || !exists} onClick={enable}>{enabling ? "Check wallet" : "Enable trading"}</button> : <>
              <input inputMode="decimal" aria-label="HYPE to sell" placeholder={hype(spotHype)} value={sell} onChange={(e) => setSell(clean(e.target.value))} />
              <button type="button" className="pz-mini strong" disabled={!!busy || !((Number(sell) || spotHype) > 0)} onClick={() => run("sell", "Sold.", async () => { await sellHype(user, Number(sell) || spotHype); setSell(""); })}>{busy === "sell" ? "Selling" : "Sell"}</button>
            </>}
          </div>
        </li>
        <li>
          <i>4</i>
          <div><b>Move USDC to perps</b><span>Spot USDC: {account ? usd(spotUsdc, 2) : "–"}</span></div>
          <div className="pz-do">
            <input inputMode="decimal" aria-label="USDC to move" placeholder={String(Math.floor(spotUsdc * 100) / 100)} value={move} onChange={(e) => setMove(clean(e.target.value))} />
            <button type="button" className="pz-mini strong" disabled={!!busy || !((Number(move) || spotUsdc) > 0)} onClick={() => run("move", "Moved. You can trade now.", async () => { const { eth, from } = await connect(); await moveUsdc(eth, from, Number(move) || spotUsdc, true); setMove(""); })}>{busy === "move" ? "Check wallet" : "Move"}</button>
          </div>
        </li>
      </ol>
      {(msg || enableErr) && <p className={msg?.ok ? "pz-ok" : "pz-err"} role="status">{msg?.text ?? enableErr}</p>}
      <a className="t-btn nx-cta pz-link" href="/terminal/perps" aria-disabled={!account || account.free <= 0}>Start trading</a>
    </div>
  );
}
