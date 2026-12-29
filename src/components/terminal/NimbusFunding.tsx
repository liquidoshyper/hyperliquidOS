"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { session } from "@/lib/terminal/wallet";
import { connectWallet, hype, hypeBalance, openClient, type EvmAccount, type EvmClient, type EvmProviderWallet, type PaymentPreview, type Sdk } from "@/lib/nimbus/sdk";

type Stage = "idle" | "opening" | "wallet" | "phrase" | "register" | "ready";
type Ask = { title: string; rows: [string, string][]; note?: string; done: (ok: boolean) => void };
type Receipt = { what: string; tx?: string };

const short = (a: string) => (a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a);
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
    setStage("idle"); setFrom(""); setNimbusAddr(""); setNewWords(""); setTyped(""); setBal(null); setDep(""); setWd(""); setDest(""); setAsk(null); setReceipts([]); setUnsure(""); setErr(why);
  }, []);
  const watch = (eth: { on?: (ev: string, fn: () => void) => void }) => {
    eth.on?.("accountsChanged", () => reset("The wallet changed account. Start again."));
    eth.on?.("chainChanged", () => reset("The wallet changed network. Start again."));
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setErr(""); setBusy(label);
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(""); }
  };

  const start = () => run("Loading Nimbus", async () => {
    setStage("opening");
    try {
      const { sdk, client } = await openClient();
      ref.current = { sdk, client };
      setUnchecked(!client.relayerImagesChecked);
      setStage("wallet");
    } catch (e) { setStage("idle"); throw e; }
  });

  const connect = () => run("Waiting for the wallet", async () => {
    const { sdk, client } = ref.current; if (!sdk || !client) return;
    const s = await session();
    ref.current.wallet = connectWallet(sdk, client, s.eth as never, s.from);
    watch(s.eth as never);
    setFrom(s.from); setStage("phrase");
  });

  const makePhrase = () => run("Creating a phrase", async () => {
    const { sdk, client } = ref.current; if (!sdk || !client) return;
    const phrase = await sdk.createQuantumPhrase(client);
    try { setNewWords(sdk.revealQuantumPhrase(phrase)); } finally { phrase[Symbol.dispose](); }
  });

  const refresh = useCallback(async () => {
    const { sdk, account } = ref.current; if (!sdk || !account) return;
    setBal(await hypeBalance(sdk, account));
  }, []);

  const unlock = () => run("Unlocking, your wallet may ask to sign twice", async () => {
    const { sdk, client, wallet } = ref.current; if (!sdk || !client || !wallet) return;
    const quantumPhrase = sdk.toQuantumPhrase(typed.trim().replace(/\s+/g, " "));
    try {
      const account = await sdk.unlockWithWallet(client, { wallet, quantumPhrase });
      ref.current.account = account;
      setTyped(""); setNewWords(""); setNimbusAddr(String(account.address));
      const reg = await sdk.readRegistration(account);
      if (reg.kind === "registered") { setStage("ready"); await refresh(); }
      else if (reg.kind === "registeredWithOtherKeys") throw new Error("This wallet is already registered with a different phrase. Use the phrase it was registered with.");
      else setStage("register");
    } finally { quantumPhrase[Symbol.dispose](); }
  });

  const confirm = (a: Omit<Ask, "done">) => new Promise<boolean>((done) => setAsk({ ...a, done: (ok) => { setAsk(null); done(ok); } }));

  const doRegister = () => run("Registering", async () => {
    const { sdk, wallet, account } = ref.current; if (!sdk || !wallet || !account) return;
    await sdk.register(account, { wallet }, {
      confirmRegistration: (p) => confirm({ title: "Register this account", rows: [["Wallet", short(String(p.wallet))], ["Nimbus address", short(String(account.address))]], note: "Registration is public: it links this wallet to this Nimbus address on Elysium." }),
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

  const pay = (label: string, what: string, send: (sdk: Sdk, account: EvmAccount, wallet: EvmProviderWallet) => Promise<{ slot: unknown; transactionReference?: unknown }>) => run(label, async () => {
    const { sdk, account, wallet } = ref.current; if (!sdk || !account || !wallet) return;
    setUnsure("");
    try {
      const receipt = await send(sdk, account, wallet);
      setReceipts((r) => [{ what, tx: receipt.transactionReference ? String(receipt.transactionReference) : undefined }, ...r]);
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

  const deposit = () => pay("Depositing, follow your wallet", `Deposited ${dep} HYPE`, (sdk, account, wallet) =>
    sdk.deposit(account, { wallet, mint: sdk.elysiumMainnetContractAddresses.wrappedNative, amount: sdk.parseTokenAmount(dep.trim(), sdk.toUnsignedInteger8(18n)) }, { confirmPayment: review("Deposit into Nimbus", "Your Nimbus account"), permit2Approval: "exact" }) as never);

  const withdraw = () => pay("Withdrawing, proving can take a while", `Withdrew ${wd} HYPE to ${short(dest.trim())}`, (sdk, account) => {
    const parsed = sdk.parseRecipient(ref.current.client!, { text: dest.trim() });
    if (parsed.kind !== "wallet") throw new Error("Enter a wallet address");
    return sdk.withdraw(account, { mint: sdk.elysiumMainnetContractAddresses.wrappedNative, amount: sdk.parseTokenAmount(wd.trim(), sdk.toUnsignedInteger8(18n)), destination: parsed.wallet }, { confirmPayment: review("Withdraw to the trading account", short(dest.trim())) }) as never;
  });

  const sameAsFunding = isAddr(dest) && dest.trim().toLowerCase() === from;
  const num = (v: string) => /^\d+(\.\d{1,18})?$/.test(v.trim()) && Number(v) > 0;

  return (
    <div className="nf">
      {stage === "idle" || stage === "opening" ? (
        <div className="nf-step">
          <p>Run steps 2 and 3 here. Your wallet signs every step. HYLQ never sees your phrase and holds no funds. HYPE only, for now.</p>
          <button className="nf-btn" onClick={start} disabled={!!busy}>{busy || "Start"}</button>
        </div>
      ) : null}

      {unchecked && stage !== "idle" && stage !== "opening" ? <p className="nf-policy">During payment the SDK checks the relayer&apos;s enclave attestation. The enclave&apos;s software image is not checked against a governance-signed list, because none is published for Elysium yet.</p> : null}

      {stage === "wallet" ? (
        <div className="nf-step"><h3>Connect the funding wallet</h3><p>This is the wallet that holds the HYPE today, not the new trading account.</p><button className="nf-btn" onClick={connect} disabled={!!busy}>{busy || "Connect wallet"}</button></div>
      ) : null}

      {stage === "phrase" ? (
        <div className="nf-step">
          <h3>Quantum Phrase</h3>
          <p>Wallet {short(from)}. A Nimbus account is opened by this wallet plus a 24-word phrase. The same wallet with a different phrase opens a different account. Write the words on paper; this page does not keep them.</p>
          {newWords ? <div className="nf-words" aria-label="New phrase">{newWords.split(" ").map((w, i) => <span key={i}><i>{i + 1}</i>{w}</span>)}</div> : null}
          <div className="nf-row">
            <button className="nf-btn ghost" onClick={makePhrase} disabled={!!busy}>{newWords ? "Make another" : "I am new: make a phrase"}</button>
            {newWords ? <button className="nf-btn ghost" onClick={() => setNewWords("")}>Hide the words</button> : null}
          </div>
          <label className="nf-label" htmlFor="nf-phrase">{newWords ? "Type the 24 words back to confirm you saved them" : "Enter your 24 words"}</label>
          <textarea id="nf-phrase" className="nf-area" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
          <button className="nf-btn" onClick={unlock} disabled={!!busy || typed.trim().split(/\s+/).length !== 24 || (!!newWords && typed.trim().replace(/\s+/g, " ") !== newWords)}>{busy || "Unlock"}</button>
        </div>
      ) : null}

      {stage === "register" ? (
        <div className="nf-step"><h3>Register once</h3><p>Nimbus address {short(nimbusAddr)}. Registration is a public transaction that links wallet {short(from)} to this Nimbus address. It is needed once before the first deposit.</p><button className="nf-btn" onClick={doRegister} disabled={!!busy}>{busy || "Register"}</button></div>
      ) : null}

      {stage === "ready" ? (
        <>
          <div className="nf-bal"><span>Private balance</span><b>{bal ? `${bal.available} HYPE` : "…"}</b>{bal && bal.pending !== "0" ? <em>{bal.pending} HYPE arriving</em> : null}<button className="nf-link" onClick={() => run("Refreshing", refresh)} disabled={!!busy}>Refresh</button></div>
          <div className="nf-grid">
            <div className="nf-step">
              <h3>Deposit</h3>
              <p>From {short(from)}. Public: the chain shows this wallet depositing. Keep some HYPE in the wallet for gas.</p>
              <label className="nf-label" htmlFor="nf-dep">Amount in HYPE</label>
              <input id="nf-dep" className="nf-input" inputMode="decimal" placeholder="0.0" value={dep} onChange={(e) => setDep(e.target.value)} />
              <button className="nf-btn" onClick={deposit} disabled={!!busy || !num(dep)}>Review deposit</button>
            </div>
            <div className="nf-step">
              <h3>Withdraw to the trading account</h3>
              <p>Paste the address of the new account from step 1. Wait a while after depositing, and use a different amount.</p>
              <label className="nf-label" htmlFor="nf-dest">Trading account address</label>
              <input id="nf-dest" className="nf-input" placeholder="0x…" value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} />
              {sameAsFunding ? <p className="nf-err">That is the funding wallet. Sending back to it links nothing new, and hides nothing.</p> : null}
              <label className="nf-label" htmlFor="nf-wd">Amount in HYPE</label>
              <input id="nf-wd" className="nf-input" inputMode="decimal" placeholder="0.0" value={wd} onChange={(e) => setWd(e.target.value)} />
              <button className="nf-btn" onClick={withdraw} disabled={!!busy || !num(wd) || !isAddr(dest) || sameAsFunding}>Review withdrawal</button>
            </div>
          </div>
        </>
      ) : null}

      {busy && stage !== "idle" && stage !== "opening" ? <p className="nf-busy" role="status">{busy}…</p> : null}
      {unsure ? <p className="nf-err" role="alert">{unsure}</p> : null}
      {err ? <p className="nf-err" role="alert">{err}</p> : null}
      {receipts.length ? <ul className="nf-receipts">{receipts.map((r, i) => <li key={i}>{r.what}{r.tx ? <span> · {short(r.tx)}</span> : null}</li>)}</ul> : null}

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
