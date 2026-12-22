"use client";
import { useRef, useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { buildIncreaseV3, buildMintV3, POSITION_MANAGER, V3_POSITION_MANAGER, v3PoolAbi } from "@/lib/terminal/collect";
import { EXPLORER, short } from "@/lib/terminal/format";
import { alignTick, amountsForLiquidity, buildApprovals, buildIncrease, buildMint, erc20Abi, type Hex, liquidityForAmounts, PERMIT2, permit2Abi, type PoolKey, STATE_VIEW, stateViewAbi, type Tx } from "@/lib/terminal/liquidity-tx";
import { dryRun, type Eth, mined, readCall, sendTx, session } from "@/lib/terminal/wallet";

const NATIVE = "0x0000000000000000000000000000000000000000";
const WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81"; // v3 pools hold wrapped HYPE; the wallet pays it in plain HYPE
const RANGES = [{ label: "Full range", pct: 0 }, { label: "±50%", pct: 50 }, { label: "±20%", pct: 20 }, { label: "±10%", pct: 10 }];
const SLIPPAGE_BPS = 100n; // the pool may take up to 1% more than quoted if the price moves before mining

interface Plan { from: Hex; eth: Eth; steps: { label: string; tx: Tx }[]; need0: bigint; need1: bigint; max0: bigint; max1: bigint; lo: number; hi: number }
type Token = { address: string; symbol: string; decimals: number };

/** Opens a new Uniswap v4 or v3 position in this pool, or with `position` adds to that existing one, from the visitor's wallet. Every transaction is previewed before the wallet is asked. */
export function AddLiquidity({ poolId, poolKey, token0: raw0, token1: raw1, protocol = "v4", position }: { poolId: string; poolKey: PoolKey; token0: Token; token1: Token; protocol?: "v3" | "v4"; position?: { tokenId: string; owner: string; tickLower: number; tickUpper: number } }) {
  const v3 = protocol === "v3";
  const isNative = (t: Token) => t.address.toLowerCase() === (v3 ? WHYPE : NATIVE);
  const plain = (t: Token) => (v3 && isNative(t) ? { ...t, symbol: "HYPE" } : t);
  const token0 = plain(raw0), token1 = plain(raw1);
  const dialog = useRef<HTMLDialogElement>(null);
  const [range, setRange] = useState(0);
  const [side, setSide] = useState<0 | 1>(0);
  const [amount, setAmount] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hash, setHash] = useState("");
  const fmt = (v: bigint, t: Token) => Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumSignificantDigits: 6 });
  const reset = () => { setPlan(null); setDone(0); setMsg(""); setHash(""); };

  async function quote() {
    reset(); setBusy(true);
    try {
      const tok = side === 0 ? token0 : token1;
      let want: bigint;
      try { want = parseUnits(amount.trim().replace(",", "."), tok.decimals); } catch { throw new Error("Enter an amount as a number."); }
      if (want <= 0n) throw new Error("Enter an amount above zero.");
      const { eth, from } = await session();
      const slot = v3
        ? decodeFunctionResult({ abi: v3PoolAbi, functionName: "slot0", data: await readCall(eth, poolId as Hex, encodeFunctionData({ abi: v3PoolAbi, functionName: "slot0" })) })
        : decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [poolId as Hex] })) });
      const sqrtP = slot[0], tick = slot[1];
      if (sqrtP === 0n) throw new Error("This pool is not initialised.");
      const pct = RANGES[range].pct, sp = poolKey.tickSpacing;
      const lo = position ? position.tickLower : pct ? alignTick(tick + Math.round(Math.log(1 - pct / 100) / Math.log(1.0001)), sp) : alignTick(-887272, sp);
      const hi = position ? position.tickUpper : pct ? alignTick(tick + Math.round(Math.log(1 + pct / 100) / Math.log(1.0001)), sp, true) : alignTick(887272, sp);
      if (position) {
        if (from !== position.owner.toLowerCase()) throw new Error(`Connect the wallet that owns this position (${short(position.owner)}).`);
        // Outside its range a position takes one token only: token 0 while the price is below, token 1 while above.
        const only = tick < lo ? 0 : tick >= hi ? 1 : null;
        if (only !== null && only !== side) throw new Error(`This position is out of range and takes only ${(only === 0 ? token0 : token1).symbol} right now. Enter a ${(only === 0 ? token0 : token1).symbol} amount.`);
      }
      const HUGE = 1n << 120n;
      const liquidity = liquidityForAmounts(sqrtP, lo, hi, side === 0 ? want : HUGE, side === 1 ? want : HUGE);
      if (liquidity <= 0n) throw new Error("That amount is too small for this range.");
      const need = amountsForLiquidity(sqrtP, lo, hi, liquidity);
      // v4 settles an exact liquidity and may take up to 1% more; v3 takes at most the quoted amounts and reverts below 99% of them.
      const room = (v: bigint) => (v3 ? v : v + (v * SLIPPAGE_BPS) / 10_000n + 1n);
      const max0 = room(need.amount0), max1 = room(need.amount1);
      const steps: Plan["steps"] = [];
      const expiry = Math.floor(Date.now() / 1000) + 1800;
      for (const [t, max] of [[token0, max0], [token1, max1]] as const) {
        const native = isNative(t);
        const bal = native
          ? BigInt((await eth.request({ method: "eth_getBalance", params: [from, "latest"] })) as string)
          : decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: await readCall(eth, t.address, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [from] })) });
        if (bal < max) throw new Error(`Not enough ${t.symbol}: this needs up to ${fmt(max, t)} and the wallet holds ${fmt(bal, t)}.`);
        if (native || max === 0n) continue;
        if (v3) {
          const a = decodeFunctionResult({ abi: erc20Abi, functionName: "allowance", data: await readCall(eth, t.address, encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [from, V3_POSITION_MANAGER] })) });
          if (a < max) steps.push({ label: `Allow the v3 position manager to move up to ${fmt(max, t)} ${t.symbol}`, tx: { to: t.address as Hex, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [V3_POSITION_MANAGER, max] }), value: 0n } });
          continue;
        }
        const ap = buildApprovals(t.address as Hex, max, expiry);
        const a1 = decodeFunctionResult({ abi: erc20Abi, functionName: "allowance", data: await readCall(eth, t.address, encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [from, PERMIT2] })) });
        if (a1 < max) steps.push({ label: `Allow Permit2 to move up to ${fmt(max, t)} ${t.symbol}`, tx: ap.erc20 });
        const a2 = decodeFunctionResult({ abi: permit2Abi, functionName: "allowance", data: await readCall(eth, PERMIT2, encodeFunctionData({ abi: permit2Abi, functionName: "allowance", args: [from, t.address as Hex, POSITION_MANAGER] })) });
        if (a2[0] < max || a2[1] < Math.floor(Date.now() / 1000) + 300) steps.push({ label: `Allow the PositionManager to use that ${t.symbol} for 30 minutes`, tx: ap.permit2 });
      }
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900), min = (v: bigint) => (v * (10_000n - SLIPPAGE_BPS)) / 10_000n;
      if (position && v3) steps.push({ label: "Increase liquidity", tx: buildIncreaseV3({ tokenId: BigInt(position.tokenId), amount0Desired: max0, amount1Desired: max1, amount0Min: min(max0), amount1Min: min(max1), deadline, value: isNative(token0) ? max0 : isNative(token1) ? max1 : 0n }) });
      else if (position) steps.push({ label: "Increase liquidity", tx: buildIncrease({ tokenId: BigInt(position.tokenId), liquidity, amount0Max: max0, amount1Max: max1, currency0: poolKey.currency0, currency1: poolKey.currency1, payer: from, deadline }) });
      else if (v3) steps.push({ label: "Add liquidity", tx: buildMintV3({ token0: token0.address as Hex, token1: token1.address as Hex, fee: poolKey.fee, tickLower: lo, tickUpper: hi, amount0Desired: max0, amount1Desired: max1, amount0Min: min(max0), amount1Min: min(max1), recipient: from, deadline, value: isNative(token0) ? max0 : isNative(token1) ? max1 : 0n }) });
      else steps.push({ label: "Add liquidity", tx: buildMint({ key: poolKey, tickLower: lo, tickUpper: hi, liquidity, amount0Max: max0, amount1Max: max1, owner: from, deadline: BigInt(Math.floor(Date.now() / 1000) + 900) }) });
      setPlan({ from, eth, steps, need0: need.amount0, need1: need.amount1, max0, max1, lo, hi });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong. Nothing was sent."); }
    finally { setBusy(false); }
  }

  async function next() {
    if (!plan) return;
    const step = plan.steps[done];
    setBusy(true); setMsg("");
    try {
      // Dry run each step right before it is sent; a failing step never reaches the wallet.
      if (!(await dryRun(plan.eth, plan.from, step.tx))) throw new Error("The dry run failed, so nothing was sent. The price may have moved: quote again.");
      let h: string;
      try { h = await sendTx(plan.eth, plan.from, step.tx); } catch { throw new Error("The transaction was not sent."); }
      setMsg("Waiting for the transaction to be mined…");
      if (!(await mined(plan.eth, h))) throw new Error("The transaction failed or was not mined in time. Check your wallet.");
      setMsg(""); setHash(h); setDone(done + 1);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  const finished = plan !== null && done >= plan.steps.length;
  return (
    <>
      <button type="button" className={position ? "t-btn ghost" : "t-btn"} onClick={() => dialog.current?.showModal()}>{position ? "Increase liquidity" : "Add liquidity"}</button>
      <dialog ref={dialog} className="cw al" aria-label={position ? "Increase liquidity" : "Add liquidity"} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="cw-box">
          <div className="cw-head"><h2>{position ? "Increase liquidity" : "Add liquidity"}</h2><button type="button" className="cw-x" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
          <p className="cw-lead">{token0.symbol} / {token1.symbol} on Uniswap {protocol}{position ? `, position #${position.tokenId}` : ""}. Your wallet confirms every step.</p>
          <fieldset className="al-set" disabled={busy || (plan !== null && done > 0)}>
            {!position && <><legend>Price range</legend>
            <div className="al-seg">{RANGES.map((r, i) => <button key={r.label} type="button" aria-pressed={range === i} onClick={() => { setRange(i); reset(); }}>{r.label}</button>)}</div></>}
            <legend>Amount</legend>
            <div className="al-amt">
              <input type="text" inputMode="decimal" placeholder="0.0" aria-label="Amount to deposit" value={amount} maxLength={40} onChange={(e) => { setAmount(e.target.value); reset(); }} />
              <div className="al-seg">{[token0, token1].map((t, i) => <button key={i} type="button" aria-pressed={side === i} onClick={() => { setSide(i as 0 | 1); reset(); }}>{t.symbol}</button>)}</div>
            </div>
          </fieldset>
          {!plan && <button type="button" className="t-btn al-go" disabled={busy || !amount.trim()} onClick={quote}>{busy ? "Checking…" : "Preview"}</button>}
          {plan && (
            <div className="al-plan">
              <dl>
                <div><dt>You deposit about</dt><dd>{fmt(plan.need0, token0)} {token0.symbol} + {fmt(plan.need1, token1)} {token1.symbol}</dd></div>
                <div><dt>{v3 ? "At least 99% of that, at most" : "At most (1% price room)"}</dt><dd>{fmt(plan.max0, token0)} {token0.symbol} + {fmt(plan.max1, token1)} {token1.symbol}</dd></div>
                <div><dt>{position ? "Paid from" : "Position goes to"}</dt><dd>{short(plan.from)}</dd></div>
              </dl>
              <ol>{plan.steps.map((s, i) => <li key={i} className={i < done ? "ok" : i === done ? "now" : ""}>{s.label}</li>)}</ol>
              {finished
                ? <p className="al-done" role="status">Liquidity added. <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></p>
                : <button type="button" className="t-btn al-go" disabled={busy} onClick={next}>{busy ? "Working…" : `Step ${done + 1} of ${plan.steps.length}: confirm in wallet`}</button>}
            </div>
          )}
          <p className="cw-msg" role="status">{msg}</p>
        </div>
      </dialog>
    </>
  );
}
