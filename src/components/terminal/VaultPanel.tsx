"use client";
import { useState } from "react";
import { TokenIcon } from "./TokenIcon";
import { useRouter } from "next/navigation";
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { EXPLORER } from "@/lib/terminal/format";
import { amountsForLiquidity, erc20Abi, liquidityForAmounts, stateViewAbi, type Tx } from "@/lib/terminal/liquidity-tx";
import { STATE_VIEW, vaultAbi } from "@/lib/terminal/vault-shared";
import { dryRun, mined, readCall, sendTx, session, type Eth } from "@/lib/terminal/wallet";

type Hex = `0x${string}`;
interface Token { address: string; symbol: string; decimals: number }
interface Props { vault: string; poolId: string; token0: Token; token1: Token; tickLower: number; tickUpper: number }
interface Plan { eth: Eth; from: Hex; rows: [string, string][]; steps: { label: string; tx: Tx }[]; doneText: string }
const NATIVE = "0x0000000000000000000000000000000000000000";
const SLIPPAGE_BPS = 100n;
const HUGE = 1n << 120n;

/** Deposit, withdraw and compound for one vault. Every step is dry-run on chain before the wallet is asked. */
export function VaultPanel({ vault, poolId, token0, token1, tickLower, tickUpper }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const [side, setSide] = useState<0 | 1>(0);
  const [amount, setAmount] = useState("");
  const [pct, setPct] = useState(100);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hash, setHash] = useState("");
  const to = vault as Hex;
  const fmt = (v: bigint, t: Token) => Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumSignificantDigits: 6 });
  const reset = () => { setPlan(null); setDone(0); setMsg(""); setHash(""); };
  const finished = plan !== null && done >= plan.steps.length;
  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 900);
  const read = async <N extends "totalAmounts" | "totalSupply" | "balanceOf">(eth: Eth, functionName: N, args: readonly unknown[] = []) =>
    decodeFunctionResult({ abi: vaultAbi, functionName, data: await readCall(eth, to, encodeFunctionData({ abi: vaultAbi, functionName, args } as never)) } as never) as unknown;

  async function previewDeposit() {
    reset(); setBusy(true);
    try {
      const tok = side === 0 ? token0 : token1;
      let want: bigint;
      try { want = parseUnits(amount.trim().replace(",", "."), tok.decimals); } catch { throw new Error("Enter an amount as a number."); }
      if (want <= 0n) throw new Error("Enter an amount above zero.");
      const { eth, from } = await session();
      const slot = decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [poolId as Hex] })) });
      const sqrtP = slot[0];
      if (sqrtP === 0n) throw new Error("This pool is not initialised.");
      const liquidity = liquidityForAmounts(sqrtP, tickLower, tickUpper, side === 0 ? want : HUGE, side === 1 ? want : HUGE);
      if (liquidity <= 2000n) throw new Error("That amount is too small.");
      const need = amountsForLiquidity(sqrtP, tickLower, tickUpper, liquidity);
      const room = (v: bigint) => v + (v * SLIPPAGE_BPS) / 10_000n + 1n;
      const max0 = room(need.amount0), max1 = room(need.amount1);
      const steps: Plan["steps"] = [];
      for (const [t, max] of [[token0, max0], [token1, max1]] as const) {
        const native = t.address.toLowerCase() === NATIVE;
        const bal = native
          ? BigInt((await eth.request({ method: "eth_getBalance", params: [from, "latest"] })) as string)
          : decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: await readCall(eth, t.address, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [from] })) });
        if (bal < max) throw new Error(`Not enough ${t.symbol}: this needs up to ${fmt(max, t)} and the wallet holds ${fmt(bal, t)}.`);
        if (native) continue;
        const allowed = decodeFunctionResult({ abi: erc20Abi, functionName: "allowance", data: await readCall(eth, t.address, encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [from, to] })) });
        if (allowed < max) steps.push({ label: `Allow the vault to move up to ${fmt(max, t)} ${t.symbol}`, tx: { to: t.address as Hex, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [to, max] }), value: 0n } });
      }
      const native0 = token0.address.toLowerCase() === NATIVE;
      steps.push({ label: "Deposit into the vault", tx: { to, data: encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [liquidity, max0, max1, from, deadline()] }), value: native0 ? max0 : 0n } });
      setPlan({ eth, from, steps, doneText: "Deposit complete.", rows: [
        ["You deposit about", `${fmt(need.amount0, token0)} ${token0.symbol} + ${fmt(need.amount1, token1)} ${token1.symbol}`],
        ["At most (1% price room)", `${fmt(max0, token0)} ${token0.symbol} + ${fmt(max1, token1)} ${token1.symbol}`],
        ["Unused amounts", "Returned in the same transaction"],
      ] });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function previewWithdraw() {
    reset(); setBusy(true);
    try {
      const { eth, from } = await session();
      const mine = (await read(eth, "balanceOf", [from])) as bigint;
      if (mine === 0n) throw new Error("This wallet holds no shares of the vault.");
      const shares = (mine * BigInt(pct)) / 100n;
      const [total0, total1] = (await read(eth, "totalAmounts")) as readonly [bigint, bigint];
      const supply = (await read(eth, "totalSupply")) as bigint;
      const out0 = (total0 * shares) / supply, out1 = (total1 * shares) / supply;
      const min = (v: bigint) => (v * (10_000n - SLIPPAGE_BPS)) / 10_000n;
      setPlan({ eth, from, doneText: "Withdrawal complete.",
        steps: [{ label: `Withdraw ${pct}% of your shares`, tx: { to, data: encodeFunctionData({ abi: vaultAbi, functionName: "withdraw", args: [shares, min(out0), min(out1), from, deadline()] }), value: 0n } }],
        rows: [
          ["You receive about", `${fmt(out0, token0)} ${token0.symbol} + ${fmt(out1, token1)} ${token1.symbol}`],
          ["At least (1% price room)", `${fmt(min(out0), token0)} ${token0.symbol} + ${fmt(min(out1), token1)} ${token1.symbol}`],
          ["Paid to", `${from.slice(0, 6)}…${from.slice(-4)}`],
        ] });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function single(label: string, functionName: "compound" | "claimPlatformFees", doneText: string) {
    reset(); setBusy(true);
    try {
      const { eth, from } = await session();
      setPlan({ eth, from, doneText, rows: [], steps: [{ label, tx: { to, data: encodeFunctionData({ abi: vaultAbi, functionName }), value: 0n } }] });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function next() {
    if (!plan) return;
    const step = plan.steps[done];
    setBusy(true); setMsg("");
    try {
      if (!(await dryRun(plan.eth, plan.from, step.tx))) throw new Error("The chain rejected this step in a dry run, so nothing was sent. The price may have moved: preview again.");
      let tx: string;
      try { tx = await sendTx(plan.eth, plan.from, step.tx); } catch { throw new Error("The transaction was not sent."); }
      setHash(tx); setMsg("Waiting for the transaction to be mined…");
      if (!(await mined(plan.eth, tx))) throw new Error("The transaction did not succeed on chain.");
      setMsg(""); setDone(done + 1);
      if (done + 1 >= plan.steps.length) router.refresh();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="nx-card nx-desk">
      <h2 className="nx-desk-title">{tab === "deposit" ? "New position" : "Withdraw"}</h2>
      <div className="nx-seg nx-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "deposit"} aria-pressed={tab === "deposit"} onClick={() => { setTab("deposit"); reset(); }}>Deposit</button>
        <button type="button" role="tab" aria-selected={tab === "withdraw"} aria-pressed={tab === "withdraw"} onClick={() => { setTab("withdraw"); reset(); }}>Withdraw</button>
      </div>
      {tab === "deposit"
        ? <label className="nx-field">
            <span className="nx-label">You supply</span>
            <span className="nx-row"><input className="nx-amount" type="text" inputMode="decimal" placeholder="0" aria-label="Amount to deposit" value={amount} maxLength={40} disabled={busy || (plan !== null && !finished)} onChange={(e) => { setAmount(e.target.value); reset(); }} />
              <button type="button" className="nx-token" disabled={busy || (plan !== null && !finished)} onClick={(e) => { e.preventDefault(); setSide(side === 0 ? 1 : 0); reset(); }} aria-label={`Amount is in ${[token0, token1][side].symbol}. Switch token`}><TokenIcon address={[token0, token1][side].address} symbol={[token0, token1][side].symbol} size={24} /><b>{[token0, token1][side].symbol}</b></button></span>
            <span className="nx-sub"><span>The matching amount of {[token0, token1][side === 0 ? 1 : 0].symbol} is worked out in the preview</span></span>
          </label>
        : <div className="nx-field">
            <span className="nx-label">Share of your position to withdraw</span>
            <div className="nx-seg">{[25, 50, 100].map((p) => <button key={p} type="button" aria-pressed={pct === p} disabled={busy || (plan !== null && !finished)} onClick={() => { setPct(p); reset(); }}>{p}%</button>)}</div>
          </div>}
      {!plan && <button type="button" className="t-btn nx-cta" disabled={busy || (tab === "deposit" && !amount.trim())} onClick={tab === "deposit" ? previewDeposit : previewWithdraw}>{busy ? "Checking…" : tab === "deposit" ? (amount.trim() ? "Preview deposit" : "Enter an amount") : "Preview withdrawal"}</button>}
      {plan && (
        <div className="al-plan">
          {plan.rows.length > 0 && <dl>{plan.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          <ol>{plan.steps.map((s, i) => <li key={i} className={i < done ? "ok" : i === done ? "now" : ""}>{s.label}</li>)}</ol>
          {finished
            ? <p className="al-done" role="status">{plan.doneText} <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></p>
            : <button type="button" className="t-btn nx-cta" disabled={busy} onClick={next}>{busy ? "Working…" : `Step ${done + 1} of ${plan.steps.length}: confirm in wallet`}</button>}
        </div>
      )}
      <p className="cw-msg" role="status">{msg}</p>
      <div className="vt-more">
        <button type="button" className="t-btn ghost" disabled={busy} onClick={() => single("Put collected fees back into the position", "compound", "Fees compounded.")}>Compound fees</button>
        <button type="button" className="t-btn ghost" disabled={busy} onClick={() => single("Pay the protocol fee to its recipient", "claimPlatformFees", "Protocol fee paid.")}>Pay out protocol fee</button>
      </div>
    </div>
  );
}
