"use client";
import { useEffect, useRef, useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { EXPLORER, short } from "@/lib/terminal/format";
import { buildApprovals, erc20Abi, type Hex, PERMIT2, permit2Abi, type PoolKey, type Tx } from "@/lib/terminal/liquidity-tx";
import { SWAP_FEE_BIPS, swapFee } from "@/lib/terminal/platform";
import { afterFee, buildSwap, buildSwapV3, UNIVERSAL_ROUTER, WHYPE } from "@/lib/terminal/swap-tx";
import { dryRun, type Eth, mined, readCall, resolveProvider, saved, sendTx, session } from "@/lib/terminal/wallet";
import { TokenIcon } from "./TokenIcon";

const NATIVE = "0x0000000000000000000000000000000000000000";
const SLIPPAGE = [{ label: "0.5%", bps: 50n }, { label: "1%", bps: 100n }, { label: "3%", bps: 300n }];
type Token = { address: string; symbol: string; decimals: number };
interface Plan { from: Hex; eth: Eth; steps: { label: string; tx: Tx }[]; pay: bigint; out: bigint; minOut: bigint }

async function fetchQuote(poolId: string, zeroForOne: boolean, amount: bigint, signal?: AbortSignal): Promise<bigint> {
  const res = await fetch(`/api/terminal/quote?pool=${poolId}&zeroForOne=${zeroForOne ? 1 : 0}&amount=${amount}`, { signal, cache: "no-store" });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; amountOut?: string; error?: string } | null;
  if (!body?.ok || !body.amountOut) throw new Error(body?.error ?? "No quote right now.");
  // What the wallet receives: the pool's quote less the platform fee, when one is set.
  return afterFee(BigInt(body.amountOut), swapFee());
}

/**
 * Buy or sell `base` against `quote` in this Uniswap v4 or v3 pool, from the visitor's wallet through
 * Uniswap's Universal Router. The quote comes from Uniswap's Quoter; every step is dry-run before the wallet is asked.
 */
export function SwapPanel({ poolId, poolKey, base: baseIn, quote: quoteIn, protocol = "v4", usd, initialSide = "buy", onPick, bare = false }: {
  poolId: string; poolKey: PoolKey; base: Token; quote: Token; protocol?: "v3" | "v4";
  /** Dollar price of one base and one quote token, when known; shown under the amounts. */
  usd?: { base: number | null; quote: number | null };
  initialSide?: "buy" | "sell";
  /** When given, the token chips open a picker instead of only naming the token. */
  onPick?: (which: "pay" | "receive") => void;
  /** Leaves the card frame to the parent, for use inside a tabbed card. */
  bare?: boolean;
}) {
  // In a v3 pool HYPE trades as its wrapped form; the router wraps and unwraps, so the visitor pays and receives plain HYPE.
  const plain = (t: Token): Token => (protocol === "v3" && t.address.toLowerCase() === WHYPE ? { ...t, symbol: "HYPE" } : t);
  const base = plain(baseIn), quote = plain(quoteIn);
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [bal, setBal] = useState<bigint | null>(null);
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(1);
  const [est, setEst] = useState<{ pay: bigint; out: bigint } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hash, setHash] = useState("");
  const seq = useRef(0);

  const tin = side === "buy" ? quote : base;
  const tout = side === "buy" ? base : quote;
  const zeroForOne = tin.address.toLowerCase() === poolKey.currency0.toLowerCase();
  const fmt = (v: bigint, t: Token) => Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumSignificantDigits: 6 });
  const minOf = (out: bigint) => out - (out * SLIPPAGE[slip].bps) / 10_000n;
  const reset = () => { setPlan(null); setDone(0); setMsg(""); setHash(""); };
  const parse = (): bigint | null => { try { const v = parseUnits(amount.trim().replace(",", "."), tin.decimals); return v > 0n ? v : null; } catch { return null; } };

  // Live estimate while typing; the newest request wins.
  useEffect(() => {
    const pay = parse();
    const mine = ++seq.current;
    if (pay === null) { setEst(null); return; }
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      fetchQuote(poolId, zeroForOne, pay, ctl.signal)
        .then((out) => { if (seq.current === mine) { setEst({ pay, out }); setMsg(""); } })
        .catch((e) => { if (seq.current === mine && !ctl.signal.aborted) { setEst(null); setMsg(e instanceof Error ? e.message : "No quote right now."); } });
    }, 350);
    return () => { clearTimeout(timer); ctl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, side, poolId]);

  // The wallet's balance of the token being paid, read only when a wallet is already connected and on Elysium.
  useEffect(() => {
    let off = false;
    setBal(null);
    const w = saved();
    if (!w) return;
    (async () => {
      try {
        const eth = await resolveProvider();
        if (!eth || ((await eth.request({ method: "eth_chainId" })) as string).toLowerCase() !== "0x1863d") return;
        const native = tin.address.toLowerCase() === (protocol === "v3" ? WHYPE : NATIVE);
        const v = native
          ? BigInt((await eth.request({ method: "eth_getBalance", params: [w.address, "latest"] })) as string)
          : decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: await readCall(eth, tin.address, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [w.address as Hex] })) });
        if (!off) setBal(v);
      } catch { /* no balance line */ }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tin.address, done]);
  const useMax = () => {
    if (bal === null) return;
    // Native HYPE also pays for gas, so a little stays behind.
    const native = tin.address.toLowerCase() === (protocol === "v3" ? WHYPE : NATIVE);
    const keep = native ? 10n ** 16n : 0n;
    const v = bal > keep ? bal - keep : 0n;
    setAmount(formatUnits(v, tin.decimals)); reset();
  };
  const flip = () => { setSide(side === "buy" ? "sell" : "buy"); setAmount(""); setEst(null); reset(); };
  const money = (v: number) => "$" + (v >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { maximumSignificantDigits: 3 }));
  const priceOf = (t: Token) => (usd ? (t.address === base.address ? usd.base : usd.quote) : null);
  const worth = (v: bigint | null, t: Token) => { const px = priceOf(t); return v === null || px === null ? "" : money(Number(formatUnits(v, t.decimals)) * px); };

  async function prepare() {
    reset(); setBusy(true);
    try {
      const pay = parse();
      if (pay === null) throw new Error("Enter an amount above zero.");
      const { eth, from } = await session();
      const native = tin.address.toLowerCase() === (protocol === "v3" ? WHYPE : NATIVE);
      const bal = native
        ? BigInt((await eth.request({ method: "eth_getBalance", params: [from, "latest"] })) as string)
        : decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: await readCall(eth, tin.address, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [from] })) });
      if (bal < pay) throw new Error(`Not enough ${tin.symbol}: the wallet holds ${fmt(bal, tin)}.`);
      const out = await fetchQuote(poolId, zeroForOne, pay);
      if (out <= 0n) throw new Error("This pool cannot fill that trade right now.");
      const minOut = minOf(out);
      const steps: Plan["steps"] = [];
      if (!native) {
        const ap = buildApprovals(tin.address as Hex, pay, Math.floor(Date.now() / 1000) + 1800, UNIVERSAL_ROUTER);
        const a1 = decodeFunctionResult({ abi: erc20Abi, functionName: "allowance", data: await readCall(eth, tin.address, encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [from, PERMIT2] })) });
        if (a1 < pay) steps.push({ label: `Allow Permit2 to move ${fmt(pay, tin)} ${tin.symbol}`, tx: ap.erc20 });
        const a2 = decodeFunctionResult({ abi: permit2Abi, functionName: "allowance", data: await readCall(eth, PERMIT2, encodeFunctionData({ abi: permit2Abi, functionName: "allowance", args: [from, tin.address as Hex, UNIVERSAL_ROUTER] })) });
        if (a2[0] < pay || a2[1] < Math.floor(Date.now() / 1000) + 300) steps.push({ label: `Allow Uniswap's router to use that ${tin.symbol} for 30 minutes`, tx: ap.permit2 });
      }
      steps.push({ label: `${side === "buy" ? "Buy" : "Sell"} ${base.symbol}`, tx: protocol === "v3"
        ? buildSwapV3({ tokenIn: tin.address as Hex, tokenOut: tout.address as Hex, fee: poolKey.fee, amountIn: pay, minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 900), platformFee: swapFee() })
        : buildSwap({ key: poolKey, zeroForOne, amountIn: pay, minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 900), fee: swapFee() }) });
      setPlan({ from, eth, steps, pay, out, minOut });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong. Nothing was sent."); }
    finally { setBusy(false); }
  }

  async function next() {
    if (!plan) return;
    const step = plan.steps[done];
    setBusy(true); setMsg("");
    try {
      // Dry run each step right before it is sent; a failing step never reaches the wallet.
      if (!(await dryRun(plan.eth, plan.from, step.tx))) throw new Error("The dry run failed, so nothing was sent. The price may have moved or gas money is short: start again.");
      let h: string;
      try { h = await sendTx(plan.eth, plan.from, step.tx); } catch { throw new Error("The transaction was not sent."); }
      setMsg("Waiting for the transaction to be mined…");
      if (!(await mined(plan.eth, h))) throw new Error("The transaction failed or was not mined in time. Check your wallet.");
      // The last step is the swap itself: tell the server so it can read it from the chain and count it.
      if (done + 1 >= plan.steps.length) void fetch("/api/terminal/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hash: h }), keepalive: true }).catch(() => {});
      setMsg(""); setHash(h); setDone(done + 1);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  const finished = plan !== null && done >= plan.steps.length;
  const locked = busy || (plan !== null && done > 0 && !finished);
  const pay = parse();
  const chip = (t: Token, which: "pay" | "receive") => onPick
    ? <button type="button" className="nx-token" disabled={locked} onClick={() => onPick(which)} aria-label={`${which === "pay" ? "Token to pay" : "Token to receive"}: ${t.symbol}. Choose another`}><TokenIcon address={t.address} symbol={t.symbol} size={24} /><b>{t.symbol}</b><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
    : <span className="nx-token"><TokenIcon address={t.address} symbol={t.symbol} size={24} /><b>{t.symbol}</b></span>;
  const rate = est && est.pay > 0n ? Number(formatUnits(est.out, tout.decimals)) / Number(formatUnits(est.pay, tin.decimals)) : null;
  return (
    <section className={bare ? "sw2" : "nx-card sw2"} id={bare ? undefined : "trade"} aria-label={`Swap ${base.symbol} and ${quote.symbol}`}>
      <label className="nx-field">
        <span className="nx-label">You pay</span>
        <span className="nx-row"><input className="nx-amount" type="text" inputMode="decimal" placeholder="0" value={amount} maxLength={40} disabled={locked} onChange={(e) => { setAmount(e.target.value); reset(); }} />{chip(tin, "pay")}</span>
        <span className="nx-sub"><span>{worth(pay, tin) || "$0"}</span>{bal !== null && <button type="button" className="nx-max" disabled={locked} onClick={(e) => { e.preventDefault(); useMax(); }}>Balance {fmt(bal, tin)} · Max</button>}</span>
      </label>
      <button type="button" className="nx-flip" disabled={locked} onClick={flip} aria-label="Switch the two tokens"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 2.5v10M5 12.5 2.5 10M5 12.5 7.5 10M11 13.500v-10M11 3.500 8.500 6M11 3.500 13.500 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
      <div className="nx-field">
        <span className="nx-label">You receive</span>
        <span className="nx-row"><output className="nx-amount">{est ? fmt(est.out, tout) : "0"}</output>{chip(tout, "receive")}</span>
        <span className="nx-sub"><span>{worth(est ? est.out : null, tout) || "$0"}</span>{est && !plan && <span>At least {fmt(minOf(est.out), tout)} {tout.symbol}</span>}</span>
      </div>
      <div className="sw-row">
        <span>Price room</span>
        <div className="al-seg">{SLIPPAGE.map((x, i) => <button key={x.label} type="button" aria-pressed={slip === i} disabled={locked} onClick={() => { setSlip(i); reset(); }}>{x.label}</button>)}</div>
      </div>
      {!plan && <button type="button" className="t-btn nx-cta" disabled={busy || pay === null} onClick={prepare}>{busy ? "Checking…" : pay === null ? "Enter an amount" : `Swap ${tin.symbol} for ${tout.symbol}`}</button>}
      {plan && (
        <div className="al-plan">
          <dl>
            <div><dt>You pay</dt><dd>{fmt(plan.pay, tin)} {tin.symbol}</dd></div>
            <div><dt>You receive about</dt><dd>{fmt(plan.out, tout)} {tout.symbol}</dd></div>
            <div><dt>At least</dt><dd>{fmt(plan.minOut, tout)} {tout.symbol}</dd></div>
            {swapFee() && <div><dt>Platform fee</dt><dd>{SWAP_FEE_BIPS / 100}%, already taken off the amounts above</dd></div>}
            <div><dt>Wallet</dt><dd>{short(plan.from)}</dd></div>
          </dl>
          <ol>{plan.steps.map((x, i) => <li key={i} className={i < done ? "ok" : i === done ? "now" : ""}>{x.label}</li>)}</ol>
          {finished
            ? <p className="al-done" role="status">Swap done. <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a> · <button type="button" className="sw-link" onClick={() => { setAmount(""); setEst(null); reset(); }}>New swap</button></p>
            : <button type="button" className="t-btn nx-cta" disabled={busy} onClick={next}>{busy ? "Working…" : `Step ${done + 1} of ${plan.steps.length}: confirm in wallet`}</button>}
        </div>
      )}
      <p className="cw-msg" role="status">{msg}</p>
      <div className="nx-rate">
        <span>{rate !== null ? <>1 {tin.symbol} = <b>{rate.toLocaleString("en-US", { maximumSignificantDigits: 6 })}</b> {tout.symbol}</> : `Uniswap ${protocol} · from your own wallet`}</span>
        {swapFee() && <span className="nx-chip" title="Platform fee, already inside the quote">{SWAP_FEE_BIPS / 100}%</span>}
      </div>
    </section>
  );
}
