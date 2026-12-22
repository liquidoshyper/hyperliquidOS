"use client";
import { useEffect, useRef, useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { EXPLORER, short } from "@/lib/terminal/format";
import { buildApprovals, erc20Abi, type Hex, PERMIT2, permit2Abi, type PoolKey, type Tx } from "@/lib/terminal/liquidity-tx";
import { SWAP_FEE_BIPS, swapFee } from "@/lib/terminal/platform";
import { afterFee, buildSwap, buildSwapV3, UNIVERSAL_ROUTER, WHYPE } from "@/lib/terminal/swap-tx";
import { dryRun, type Eth, mined, readCall, sendTx, session } from "@/lib/terminal/wallet";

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
export function SwapPanel({ poolId, poolKey, base: baseIn, quote: quoteIn, protocol = "v4" }: { poolId: string; poolKey: PoolKey; base: Token; quote: Token; protocol?: "v3" | "v4" }) {
  // In a v3 pool HYPE trades as its wrapped form; the router wraps and unwraps, so the visitor pays and receives plain HYPE.
  const plain = (t: Token): Token => (protocol === "v3" && t.address.toLowerCase() === WHYPE ? { ...t, symbol: "HYPE" } : t);
  const base = plain(baseIn), quote = plain(quoteIn);
  const [side, setSide] = useState<"buy" | "sell">("buy");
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
      setMsg(""); setHash(h); setDone(done + 1);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  const finished = plan !== null && done >= plan.steps.length;
  const locked = busy || (plan !== null && done > 0 && !finished);
  return (
    <section className="sw" id="trade" aria-label={`Trade ${base.symbol}`}>
      <div className="sw-tabs" role="group" aria-label="Direction">
        <button type="button" className="buy" aria-pressed={side === "buy"} disabled={locked} onClick={() => { setSide("buy"); setAmount(""); setEst(null); reset(); }}>Buy {base.symbol}</button>
        <button type="button" className="sell" aria-pressed={side === "sell"} disabled={locked} onClick={() => { setSide("sell"); setAmount(""); setEst(null); reset(); }}>Sell {base.symbol}</button>
      </div>
      <label className="sw-field">
        <span>You pay</span>
        <span className="sw-in"><input type="text" inputMode="decimal" placeholder="0.0" value={amount} maxLength={40} disabled={locked} onChange={(e) => { setAmount(e.target.value); reset(); }} /><b>{tin.symbol}</b></span>
      </label>
      <div className="sw-field">
        <span>You receive about</span>
        <span className="sw-in out"><output>{est ? fmt(est.out, tout) : "–"}</output><b>{tout.symbol}</b></span>
      </div>
      <div className="sw-row">
        <span>Price room</span>
        <div className="al-seg">{SLIPPAGE.map((s, i) => <button key={s.label} type="button" aria-pressed={slip === i} disabled={locked} onClick={() => { setSlip(i); reset(); }}>{s.label}</button>)}</div>
      </div>
      {est && !plan && <p className="sw-note">At least {fmt(minOf(est.out), tout)} {tout.symbol}, or the swap is cancelled by the chain.</p>}
      {!plan && <button type="button" className={`t-btn al-go ${side}`} disabled={busy || parse() === null} onClick={prepare}>{busy ? "Checking…" : `${side === "buy" ? "Buy" : "Sell"} ${base.symbol}`}</button>}
      {plan && (
        <div className="al-plan">
          <dl>
            <div><dt>You pay</dt><dd>{fmt(plan.pay, tin)} {tin.symbol}</dd></div>
            <div><dt>You receive about</dt><dd>{fmt(plan.out, tout)} {tout.symbol}</dd></div>
            <div><dt>At least</dt><dd>{fmt(plan.minOut, tout)} {tout.symbol}</dd></div>
            {swapFee() && <div><dt>Platform fee</dt><dd>{SWAP_FEE_BIPS / 100}%, already taken off the amounts above</dd></div>}
            <div><dt>Wallet</dt><dd>{short(plan.from)}</dd></div>
          </dl>
          <ol>{plan.steps.map((s, i) => <li key={i} className={i < done ? "ok" : i === done ? "now" : ""}>{s.label}</li>)}</ol>
          {finished
            ? <p className="al-done" role="status">Swap done. <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a> · <button type="button" className="sw-link" onClick={() => { setAmount(""); setEst(null); reset(); }}>New swap</button></p>
            : <button type="button" className={`t-btn al-go ${side}`} disabled={busy} onClick={next}>{busy ? "Working…" : `Step ${done + 1} of ${plan.steps.length}: confirm in wallet`}</button>}
        </div>
      )}
      <p className="cw-msg" role="status">{msg}</p>
      <p className="sw-foot">Swaps go through Uniswap&apos;s Universal Router from your own wallet. HYLQ never holds your tokens.</p>
    </section>
  );
}
