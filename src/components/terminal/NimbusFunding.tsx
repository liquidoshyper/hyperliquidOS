"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EXPLORER } from "@/lib/terminal/format";
import { session } from "@/lib/terminal/wallet";
import { connectWallet, hype, hypeBalance, openClient, type EvmAccount, type EvmClient, type EvmProviderWallet, type PaymentPreview, type Sdk } from "@/lib/nimbus/sdk";

type Stage = "idle" | "phrase" | "register" | "ready";
type Ask = { title: string; rows: [string, string][]; note?: string; done: (ok: boolean) => void };
type Receipt = { what: string; tx?: string };

const short = (a: string) => (a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a);
/** The SDK names a transaction in bytes; show it as the usual 0x hash (32 bytes only). */
const txHex = (ref: unknown): string | undefined => {
  if (!ref || typeof (ref as ArrayLike<number>).length !== "number" || (ref as ArrayLike<number>).length !== 32) return undefined;
  return "0x" + Array.from(ref as ArrayLike<number>, (b) => b.toString(16).padStart(2, "0")).join("");
};
const isAddr = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v.trim());

/** The Nimbus step of the private trading account, run in the page: deposit HYPE, then withdraw it to the new account. The wallet signs every step; HYLQ holds nothing and stores no phrase. */
export function NimbusFunding() {
  const [stage, setStage] = useState<Stage>("idle");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [from, setFrom] = useState("");
  const [nimbusAddr, setNimbusAddr] = useState("");
  const [newWords, setNewWords] = useState("");
  const [typed, setTyped] = useState("");
  const [bal, setBal] = useState<{ available: string; pending: string } | null>(null);
  const [dep, setDep] = useState("");
  const [wd, setWd] = useState("");
  const [dest, setDest] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [unsure, setUnsure] = useState("");
  const [unchecked, setUnchecked] = useState(false);
  const [shown, setShown] = useState(false);
  const [savedIt, setSavedIt] = useState(false);
  const [remember, setRemember] = useState(true);
  const [existing, setExisting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [next, setNext] = useState<"" | "withdraw" | "trade">("");
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const ref = useRef<{ sdk?: Sdk; client?: EvmClient; wallet?: EvmProviderWallet; account?: EvmAccount }>({});

  const fail = useCallback((e: unknown) => {
    const sdk = ref.current.sdk;
    const d = sdk?.isClientError(e) ? sdk.describeClientError(e) : null;
    setErr(d ? `${d.message} (${d.code})` : e instanceof Error ? e.message : "Something went wrong.");
  }, []);

  // Close the client when the page goes away; lock the account first so nothing stays unlocked.
  useEffect(() => {
    const close = () => {
      const { sdk, client, account } = ref.current;
      if (sdk && account) void sdk.lockAccount(account).catch(() => {});
      if (sdk && client) void sdk.closeClient(client).catch(() => {});
      ref.current = {};
    };
    const onHide = (e: PageTransitionEvent) => { if (!e.persisted) close(); };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); close(); };
  }, []);

  // If the wallet switches account or network, lock the account, close the client and clear everything shown.
  const reset = useCallback((why: string) => {
    const { sdk, client, account } = ref.current;
    if (sdk && account) void sdk.lockAccount(account).catch(() => {});
    if (sdk && client) void sdk.closeClient(client).catch(() => {});
    ref.current = {};
    setStage("idle"); setNext(""); setShown(false); setSavedIt(false); setFrom(""); setNimbusAddr(""); setNewWords(""); setTyped(""); setBal(null); setDep(""); setWd(""); setDest(""); setAsk(null); setReceipts([]); setUnsure(""); setErr(why);
  }, []);
  const watch = (eth: { on?: (ev: string, fn: () => void) => void }) => {
    eth.on?.("accountsChanged", () => reset("The wallet changed account. Start again."));
    eth.on?.("chainChanged", () => reset("The wallet changed network. Start again."));
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setErr(""); setBusy(label);
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(""); }
  };

  const refresh = useCallback(async () => {
    const { sdk, account } = ref.current; if (!sdk || !account) return;
    setBal(await hypeBalance(sdk, account));
  }, []);

  const enter = async (sdk: Sdk, account: EvmAccount) => {
    ref.current.account = account;
    setTyped(""); setNewWords(""); setShown(false); setNimbusAddr(String(account.address));
    const reg = await sdk.readRegistration(account);
    if (reg.kind === "registered") { setStage("ready"); await refresh(); }
    else if (reg.kind === "registeredWithOtherKeys") throw new Error("This wallet already has a private account with a different key. Use that key.");
    else setStage("register");
  };

  const start = () => run("Connecting", async () => {
    const s = await session();
    const { sdk, client } = await openClient();
    ref.current = { sdk, client, wallet: connectWallet(sdk, client, s.eth as never, s.from) };
    setUnchecked(!client.relayerImagesChecked);
    watch(s.eth as never); setFrom(s.from);
    // A device that was remembered opens without the key.
    const saved = await sdk.unlockSaved(client, { accountName: s.from }).catch(() => undefined);
    if (saved) { await enter(sdk, saved); return; }
    const phrase = await sdk.createQuantumPhrase(client);
    try { setNewWords(sdk.revealQuantumPhrase(phrase)); } finally { phrase[Symbol.dispose](); }
    setExisting(false); setSavedIt(false); setStage("phrase");
  });

  const unlock = () => run("Opening, sign in your wallet", async () => {
    const { sdk, client, wallet } = ref.current; if (!sdk || !client || !wallet) return;
    const quantumPhrase = sdk.toQuantumPhrase((existing ? typed : newWords).trim().replace(/\s+/g, " "));
    try { await enter(sdk, await sdk.unlockWithWallet(client, { wallet, quantumPhrase }, remember ? { saveAs: from } : undefined)); }
    finally { quantumPhrase[Symbol.dispose](); }
  });

  const copy = async () => { try { await navigator.clipboard.writeText(newWords); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ } };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Private account key (24 words)\nWallet ${from}\n\n${newWords}\n\nKeep this file offline. Anyone with these words and your wallet can open the account.\n`], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = "private-account-key.txt"; a.click(); URL.revokeObjectURL(url);
  };

  const confirm = (a: Omit<Ask, "done">) => new Promise<boolean>((done) => setAsk({ ...a, done: (ok) => { setAsk(null); done(ok); } }));

  const doRegister = () => run("Activating", async () => {
    const { sdk, wallet, account } = ref.current; if (!sdk || !wallet || !account) return;
    await sdk.register(account, { wallet }, {
      confirmRegistration: (p) => confirm({ title: "Activate", rows: [["Wallet", short(String(p.wallet))], ["Private account", short(String(account.address))]], note: "Public, one time: links this wallet to the private account." }),
    });
    for (let i = 0; i < 40; i++) {
      const reg = await sdk.readRegistration(account);
      if (reg.kind === "registered") { setStage("ready"); await refresh(); return; }
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error("Registration has not landed yet. Wait a minute and unlock again.");
  });

  const review = (title: string, to: string) => (q: PaymentPreview) => {
    const sdk = ref.current.sdk!;
    return confirm({ title, rows: [["To", to], ["Arrives", `${hype(sdk, q.netAmount)} HYPE`], ["Protocol fee", `${hype(sdk, q.protocolFee)} HYPE`], ["Relayer fee", `${hype(sdk, q.relayerFee)} HYPE`], ["Total fees", `${hype(sdk, q.totalFee)} HYPE`], ["Leaves your side", `${hype(sdk, q.totalAmount)} HYPE`]], note: "Wallet gas is charged on top and shown by your wallet." });
  };

  const pay = (kind: "withdraw" | "trade", label: string, what: string, send: (sdk: Sdk, account: EvmAccount, wallet: EvmProviderWallet) => Promise<{ slot: unknown; transactionReference?: unknown }>) => run(label, async () => {
    const { sdk, account, wallet } = ref.current; if (!sdk || !account || !wallet) return;
    setUnsure("");
    try {
      const receipt = await send(sdk, account, wallet);
      setReceipts((r) => [{ what, tx: txHex(receipt.transactionReference) }, ...r]);
      setNext(kind); if (kind === "withdraw") { setTab("withdraw"); setDep(""); } else setWd("");
      await sdk.synchronise(account, { throughSlot: receipt.slot as never }).catch(() => {});
      await refresh().catch(() => {});
    } catch (e) {
      const st = sdk.readFlowFailure(e);
      if (st.mayStillLand || st.mergeMayStillLand || st.landingUnknown || st.undecidedPayment !== undefined || st.pendingDeposits.length > 0) {
        setUnsure("This payment may still land. Do not send it again. Checking its state.");
        try { await sdk.resume(account); const left = await sdk.listUnfinished(account); setUnsure(left.length ? "A payment is still unfinished. Do not send it again; check again in a few minutes." : "The earlier payment is settled. Check the balance before doing anything else."); await refresh().catch(() => {}); } catch { /* keep the message */ }
      }
      throw e;
    }
  });

  const deposit = () => pay("withdraw", "Depositing, follow your wallet", `Deposited ${dep} HYPE`, (sdk, account, wallet) =>
    sdk.deposit(account, { wallet, mint: sdk.elysiumMainnetContractAddresses.wrappedNative, amount: sdk.parseTokenAmount(dep.trim(), sdk.toUnsignedInteger8(18n)) }, { confirmPayment: review("Deposit", "Your private balance"), permit2Approval: "exact" }) as never);

  const withdraw = () => pay("trade", "Withdrawing, proving can take a while", `Withdrew ${wd} HYPE to ${short(dest.trim())}`, (sdk, account) => {
    const parsed = sdk.parseRecipient(ref.current.client!, { text: dest.trim() });
    if (parsed.kind !== "wallet") throw new Error("Enter a wallet address");
    return sdk.withdraw(account, { mint: sdk.elysiumMainnetContractAddresses.wrappedNative, amount: sdk.parseTokenAmount(wd.trim(), sdk.toUnsignedInteger8(18n)), destination: parsed.wallet }, { confirmPayment: review("Withdraw", short(dest.trim())) }) as never;
  });

  const sameAsFunding = isAddr(dest) && dest.trim().toLowerCase() === from;
  const num = (v: string) => /^\d+(\.\d{1,18})?$/.test(v.trim()) && Number(v) > 0;
  const step = stage === "idle" ? 0 : stage === "phrase" ? 1 : stage === "register" ? 2 : 3;
  const words = newWords ? newWords.split(" ") : [];

  return (
    <div className="nf">
      <ol className="nf-dots" aria-label={`Step ${step + 1} of 4`}>
        {["Wallet", "Key", "Activate", "Fund"].map((l, i) => <li key={l} className={i < step ? "past" : i === step ? "on" : ""}><i />{l}</li>)}
      </ol>

      {stage === "idle" ? (
        <div className="nf-pane">
          <h2>Fund a trading account privately</h2>
          <p>Deposit HYPE, withdraw it to a fresh account. Nothing on chain links the two.</p>
          <button className="nf-btn" onClick={start} disabled={!!busy}>{busy ? `${busy}…` : "Get started"}</button>
        </div>
      ) : null}

      {stage === "phrase" && !existing ? (
        <div className="nf-pane">
          <h2>Save your key</h2>
          <p>24 words that open your private account. Keep them offline.</p>
          <div className={`nf-words${shown ? "" : " hid"}`}>
            {words.map((w, i) => <span key={i}><i>{i + 1}</i>{shown ? w : "•••••"}</span>)}
            {!shown ? <button className="nf-reveal" onClick={() => setShown(true)}>Tap to show</button> : null}
          </div>
          <div className="nf-row">
            <button className="nf-chip" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            <button className="nf-chip" onClick={download}>Download</button>
            {shown ? <button className="nf-chip" onClick={() => setShown(false)}>Hide</button> : null}
          </div>
          <label className="nf-check"><input type="checkbox" checked={savedIt} onChange={(e) => setSavedIt(e.target.checked)} /><span>I saved my key</span></label>
          <label className="nf-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Remember me on this device</span></label>
          <button className="nf-btn" onClick={unlock} disabled={!!busy || !savedIt}>{busy ? `${busy}…` : "Continue"}</button>
          <button className="nf-link" onClick={() => setExisting(true)}>I already have a key</button>
        </div>
      ) : null}

      {stage === "phrase" && existing ? (
        <div className="nf-pane">
          <h2>Enter your key</h2>
          <p>The 24 words you saved for wallet {short(from)}.</p>
          <textarea className="nf-area" rows={4} aria-label="Your 24 words" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
          <label className="nf-check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Remember me on this device</span></label>
          <button className="nf-btn" onClick={unlock} disabled={!!busy || typed.trim().split(/\s+/).length !== 24}>{busy ? `${busy}…` : "Continue"}</button>
          <button className="nf-link" onClick={() => setExisting(false)}>I am new here</button>
        </div>
      ) : null}

      {stage === "register" ? (
        <div className="nf-pane">
          <h2>Activate</h2>
          <p>One public transaction, once. It links wallet {short(from)} to your private account.</p>
          <button className="nf-btn" onClick={doRegister} disabled={!!busy}>{busy ? `${busy}…` : "Activate"}</button>
        </div>
      ) : null}

      {stage === "ready" ? (
        <div className="nf-pane">
          <div className="nf-bal"><span>Private balance</span><b>{bal ? bal.available : "…"} <small>HYPE</small></b>{bal && bal.pending !== "0" ? <em>+{bal.pending} arriving</em> : null}</div>
          {next === "withdraw" ? <div className="nf-next"><b>Deposit done. Next:</b><ol><li>Add a new account in your wallet.</li><li>Wait a while.</li><li>Withdraw a different amount to it.</li></ol></div> : null}
          {next === "trade" ? <div className="nf-next"><b>Funds sent. Next:</b><ol><li>Switch your wallet to the new account.</li><li>Fund Perps from it.</li></ol><a className="nf-chip" href="/terminal/perps/fund">Fund Perps</a></div> : null}
          <div className="nf-tabs" role="tablist">
            <button role="tab" aria-selected={tab === "deposit"} className={tab === "deposit" ? "on" : ""} onClick={() => setTab("deposit")}>Deposit</button>
            <button role="tab" aria-selected={tab === "withdraw"} className={tab === "withdraw" ? "on" : ""} onClick={() => setTab("withdraw")}>Withdraw</button>
          </div>
          {tab === "deposit" ? (
            <>
              <div className="nf-amt"><input aria-label="Amount to deposit in HYPE" inputMode="decimal" placeholder="0.0" value={dep} onChange={(e) => setDep(e.target.value)} /><span>HYPE</span></div>
              <button className="nf-btn" onClick={deposit} disabled={!!busy || !num(dep)}>{busy ? `${busy}…` : "Deposit"}</button>
            </>
          ) : (
            <>
              <div className="nf-amt"><input aria-label="Amount to withdraw in HYPE" inputMode="decimal" placeholder="0.0" value={wd} onChange={(e) => setWd(e.target.value)} /><button className="nf-max" onClick={() => bal && setWd(bal.available)}>Max</button><span>HYPE</span></div>
              <input className="nf-input" aria-label="Trading account address" placeholder="Trading account address, 0x…" value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} />
              {sameAsFunding ? <p className="nf-err">Use a new account, not the wallet you deposited from.</p> : <p className="nf-hint">New account: in your wallet, tap Add account, then paste its address.</p>}
              <button className="nf-btn" onClick={withdraw} disabled={!!busy || !num(wd) || !isAddr(dest) || sameAsFunding}>{busy ? `${busy}…` : "Withdraw"}</button>
            </>
          )}
          <button className="nf-link" onClick={() => run("Refreshing", refresh)} disabled={!!busy}>Refresh balance</button>
        </div>
      ) : null}

      {unsure ? <p className="nf-err" role="alert">{unsure}</p> : null}
      {err ? <p className="nf-err" role="alert">{err}</p> : null}
      {receipts.length ? <ul className="nf-receipts">{receipts.map((r, i) => <li key={i}>{r.what}{r.tx ? <> · <a href={`${EXPLORER}/tx/${r.tx}`} target="_blank" rel="noreferrer">{short(r.tx)}</a></> : null}</li>)}</ul> : null}
      {unchecked && stage !== "idle" ? <p className="nf-policy">Relayer attestation is checked on each payment. Its software image is not checked against a governance-signed list.</p> : null}

      {ask ? (
        <div className="nf-ask" role="dialog" aria-modal="true" aria-label={ask.title}>
          <div className="nf-ask-card">
            <h3>{ask.title}</h3>
            <dl>{ask.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {ask.note ? <p>{ask.note}</p> : null}
            <div className="nf-row"><button className="nf-btn ghost" onClick={() => ask.done(false)}>Decline</button><button className="nf-btn" onClick={() => ask.done(true)}>Confirm</button></div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
