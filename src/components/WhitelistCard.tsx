"use client";

import { useEffect, useState } from "react";

type Method = "email" | "wallet" | "x";
type Me = { spot: number; method: Method } | null;

const NOTICES: Record<string, { text: string; ok?: boolean }> = {
  invalid: { text: "That confirmation link is not valid." },
  expired: { text: "That confirmation link has expired or was already used. Enter your email again." },
  full: { text: "The whitelist is full. Follow @hylqfi for what comes next." },
};

const LABEL: Record<Method, string> = { email: "email", wallet: "wallet", x: "X" };

type Eip1193 = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

export function WhitelistCard(props: {
  initialCount: number; cap: number; initialMe: Me;
  methods: { email: boolean; wallet: boolean; x: boolean }; notice: string | null; available: boolean;
}) {
  const { cap, methods } = props;
  const [available, setAvailable] = useState(props.available);
  const [count, setCount] = useState(props.initialCount);
  const [me, setMe] = useState<Me>(props.initialMe);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<Method | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(props.notice ? NOTICES[props.notice] ?? null : null);
  const [emailSent, setEmailSent] = useState(false);
  const [xOpen, setXOpen] = useState(false);
  const [xUser, setXUser] = useState("");

  // Drop the ?wl= notice from the address bar once shown.
  useEffect(() => {
    if (props.notice) window.history.replaceState(null, "", window.location.pathname);
  }, [props.notice]);

  // Keep the counter live.
  useEffect(() => {
    const t = setInterval(async () => {
      const r = await fetch("/api/whitelist/stats", { cache: "no-store" }).catch(() => null);
      if (r?.ok) { const d = await r.json(); setCount(d.count); setAvailable(true); if (d.me) setMe(d.me); }
    }, 30_000);
    return () => clearInterval(t);
  }, []);

  const full = count >= cap;


  async function joinEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy("email"); setMsg(null);
    try {
      await post("/api/whitelist/email", { email });
      setEmailSent(true);
    } catch (err) { setMsg({ text: (err as Error).message }); }
    finally { setBusy(null); }
  }

  async function joinX(e: React.FormEvent) {
    e.preventDefault();
    setBusy("x"); setMsg(null);
    try {
      const r = await post("/api/whitelist/x", { username: xUser });
      setMe({ spot: r.spot, method: "x" });
      if (r.status === "joined") setCount((c) => c + 1);
    } catch (err) { setMsg({ text: (err as Error).message }); }
    finally { setBusy(null); }
  }

  async function joinWallet() {
    const eth = (window as unknown as { ethereum?: Eip1193 }).ethereum;
    if (!eth) { setMsg({ text: "No wallet found. Open hylq.fi in your wallet app's browser, or install a browser wallet." }); return; }
    setBusy("wallet"); setMsg(null);
    try {
      const [address] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      if (!address) throw new Error("No account selected.");
      const { nonce, message } = await post("/api/whitelist/wallet/challenge", { address });
      const signature = await eth.request({ method: "personal_sign", params: [toHex(message), address] });
      const r = await post("/api/whitelist/wallet", { nonce, signature });
      setMe({ spot: r.spot, method: "wallet" });
      if (r.status === "joined") setCount((c) => c + 1);
    } catch (err) {
      const e = err as { code?: number; message?: string };
      setMsg({ text: e.code === 4001 ? "Request rejected in wallet." : e.message || "Wallet sign-in failed." });
    } finally { setBusy(null); }
  }

  if (!available) {
    return (
      <div className="card" role="status">
        <div className="stack">
          <p className="msg">The whitelist is temporarily unavailable. Please check back shortly.</p>
          <p className="fine">Early members may be eligible for a future airdrop. Not guaranteed.</p>
        </div>
      </div>
    );
  }

  if (me) {
    return (
      <div className="card" aria-live="polite">
        <div className="done">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hylq-mark.png" alt="" width={39} height={40} />
          <div className="done-title">You&apos;re on the list.</div>
          <div className="done-sub">Spot #{me.spot.toLocaleString("en-US")} of {cap.toLocaleString("en-US")} · via {LABEL[me.method]}</div>
          <a className="primary" style={{ marginTop: 6, minHeight: 44, fontSize: 14 }} href="https://x.com/hylqfi" target="_blank" rel="noopener noreferrer">Follow @hylqfi</a>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="stack">
        <div className="count" aria-live="polite">
          <span>Whitelist</span>
          <span>{count.toLocaleString("en-US")} / {cap.toLocaleString("en-US")}</span>
        </div>
        <div className="bar" role="progressbar" aria-label="Whitelist spots taken" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={count}>
          <div style={{ width: `${Math.min(100, (count / cap) * 100)}%` }} />
        </div>

        {full ? (
          <p className="msg">The whitelist is full. Follow <a href="https://x.com/hylqfi">@hylqfi</a> for what comes next.</p>
        ) : emailSent ? (
          <p className="msg ok" aria-live="polite">Check your inbox. Click the link we sent to {email} to claim your spot.</p>
        ) : (
          <>
            <button type="button" className="primary" onClick={joinWallet} disabled={busy !== null}>
              {busy === "wallet" ? "Check your wallet…" : "Join with wallet"}
            </button>
            <p className="hint">Recommended. Free signature, no transaction.</p>
            {methods.email && (
              <form className="row" onSubmit={joinEmail}>
                <label htmlFor="wl-email" className="sr">Email address</label>
                <input id="wl-email" className="input" type="email" required autoComplete="email" placeholder="Email address"
                  value={email} onChange={(e) => setEmail(e.target.value)} />
                <button type="submit" className="ghost pad" disabled={busy !== null}>{busy === "email" ? "Sending…" : "Join"}</button>
              </form>
            )}
            {xOpen ? (
              <form className="row" onSubmit={joinX}>
                <label htmlFor="wl-x" className="sr">X username</label>
                <input id="wl-x" className="input" required autoFocus autoComplete="off" placeholder="@username" maxLength={16}
                  value={xUser} onChange={(e) => setXUser(e.target.value)} />
                <button type="submit" className="ghost pad" disabled={busy !== null}>{busy === "x" ? "Joining…" : "Join"}</button>
              </form>
            ) : (
              <button type="button" className="ghost" onClick={() => setXOpen(true)}>Join with X username</button>
            )}
          </>
        )}

        {msg && <p className={`msg ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</p>}
        <p className="fine">Early members may be eligible for a future airdrop. Not guaranteed.</p>
      </div>
    </div>
  );
}

function toHex(s: string): string {
  return "0x" + Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
}
