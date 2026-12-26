"use client";
import { useEffect, useState } from "react";
import { toHex } from "viem";
import { ConnectWallet } from "@/components/terminal/ConnectWallet";
import { short } from "@/lib/terminal/format";
import { resolveProvider, saved } from "@/lib/terminal/wallet";

type State = { kind: "idle" } | { kind: "done"; spot: number; code: string | null; handle: string | null; x?: boolean } | { kind: "error"; text: string; code?: string | null; handle?: string | null };

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data: data as { ok?: boolean; error?: string; need?: string; spot?: number; code?: string | null; handle?: string | null; nonce?: string; message?: string } };
}

/** Connect a wallet, sign one free message, and the address is stored against the whitelist spot. */
export function AirdropRegister({ open }: { open: boolean }) {
  const [address, setAddress] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [askName, setAskName] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const a = saved()?.address ?? null;
    setAddress(a); setReady(true);
    if (!a) return;
    fetch(`/api/airdrop/status?address=${a}`).then((r) => r.json()).then((d) => { if (d?.mine) setState({ kind: "done", spot: d.mine.spot, code: null, handle: null, x: !!d.mine.x }); }).catch(() => {});
  }, []);

  async function register() {
    const before = state;
    setBusy(true); if (state.kind !== "done") setState({ kind: "idle" });
    try {
      const eth = await resolveProvider();
      if (!eth) throw new Error("No wallet found. Open hylq.fi in your wallet app's browser, or install a browser wallet.");
      const from = ((await eth.request({ method: "eth_requestAccounts" })) as string[])?.[0];
      if (!from) throw new Error("The wallet did not share an address.");
      if (address && from.toLowerCase() !== address) setAddress(from.toLowerCase());
      const ch = await post("/api/airdrop/challenge", { address: from });
      if (!ch.data.ok || !ch.data.nonce || !ch.data.message) throw new Error(ch.data.error || "Could not start. Try again.");
      const signature = await eth.request({ method: "personal_sign", params: [toHex(ch.data.message), from] });
      const r = await post("/api/airdrop/register", { nonce: ch.data.nonce, signature, username: askName ? name : "" });
      if (r.data.ok && r.data.spot) { setState({ kind: "done", spot: r.data.spot, code: r.data.code ?? null, handle: r.data.handle ?? null }); setAskName(false); return; }
      if (r.data.need === "username") setAskName(true);
      setState({ kind: "error", text: r.data.error || "Registration failed. Try again.", code: r.data.code, handle: r.data.handle });
    } catch (err) {
      const e = err as { code?: number; message?: string };
      if (before.kind === "done") setState(before);
      else setState({ kind: "error", text: e.code === 4001 ? "Request rejected in the wallet." : e.message || "Registration failed. Try again." });
    } finally { setBusy(false); }
  }

  if (!ready) return <div className="ad-card" aria-busy="true" />;
  if (state.kind === "done") {
    return (
      <div className="ad-card ad-done" role="status">
        <span className="ad-check" aria-hidden="true">✓</span>
        <div>
          <b>Wallet registered</b>
          <p>{address ? short(address) : "Your wallet"} is saved for whitelist spot #{state.spot}.{state.code || state.x ? "" : " Nothing else to do until claims open."}</p>
          {!state.code && state.x && (
            <div className="ad-code">
              <p>You joined with an X username, so one step remains: posting a short code from that X account.</p>
              <div className="ad-code-row"><button type="button" className="t-btn ghost" disabled={busy} onClick={register}>{busy ? "Check your wallet…" : "Show my code"}</button></div>
            </div>
          )}
          {state.code && <XCode code={state.code} handle={state.handle} lead="One more step, because you joined with an X username:" />}
        </div>
      </div>
    );
  }
  if (!open) return <div className="ad-card" role="status"><b>Registration has closed</b><p>The wallet list is final. Claims open on this page.</p></div>;
  return (
    <div className="ad-card">
      {address ? (
        <>
          <div className="ad-row"><span className="ad-label">Connected wallet</span><code>{short(address)}</code></div>
          {askName && (
            <label className="ad-field">
              <span>X username you joined the whitelist with</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="@username" maxLength={16} spellCheck={false} autoComplete="off" autoCapitalize="off" />
            </label>
          )}
          <div className="ad-actions">
            <button type="button" className="t-btn" disabled={busy || (askName && !name.trim())} onClick={register}>{busy ? "Check your wallet…" : askName ? "Link wallet to this username" : "Register this wallet"}</button>
            <ConnectWallet compact after="/terminal/airdrop" />
          </div>
          <p className="ad-fine">You sign one free message to prove the wallet is yours. It sends no transaction and grants no approvals.</p>
        </>
      ) : (
        <>
          <b>Connect the wallet you want the airdrop sent to</b>
          <p>Joined with a wallet? Connect that same wallet. Joined with an X username? Connect any wallet, then enter the username.</p>
          <div className="ad-actions"><ConnectWallet after="/terminal/airdrop" /></div>
        </>
      )}
      <p className={state.kind === "error" ? "ad-msg err" : "ad-msg"} role="status">{state.kind === "error" ? state.text : ""}</p>
      {state.kind === "error" && state.code && <XCode code={state.code} handle={state.handle ?? null} lead="" />}
    </div>
  );
}

/** The code an X member posts so the team can see the account chose this wallet. */
function XCode({ code, handle, lead }: { code: string; handle: string | null; lead: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ad-code">
      <p>{lead ? `${lead} post` : "Post"} this code from {handle ?? "that X account"} as a reply to the pinned post on <a href="https://x.com/hylqfi" target="_blank" rel="noreferrer">@hylqfi</a>. The team checks it before the airdrop is sent.</p>
      <div className="ad-code-row">
        <code>{code}</code>
        <button type="button" className="t-btn ghost" onClick={() => { navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => {}); }}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}
