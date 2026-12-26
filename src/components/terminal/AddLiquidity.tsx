"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, parseUnits } from "viem";
import { buildIncreaseV3, buildMintV3, POSITION_MANAGER, V3_POSITION_MANAGER, v3PoolAbi } from "@/lib/terminal/collect";
import { EXPLORER, short } from "@/lib/terminal/format";
import { alignTick, amountsForLiquidity, buildApprovals, buildIncrease, buildMint, erc20Abi, type Hex, liquidityForAmounts, PERMIT2, permit2Abi, type PoolKey, STATE_VIEW, stateViewAbi, type Tx } from "@/lib/terminal/liquidity-tx";
import { dryRun, type Eth, mined, readCall, sendTx, session } from "@/lib/terminal/wallet";
import { TokenIcon } from "./TokenIcon";

const NATIVE = "0x0000000000000000000000000000000000000000";
const WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81"; // v3 pools hold wrapped HYPE; the wallet pays it in plain HYPE
const RANGES = [{ label: "Full range", pct: 0 }, { label: "±50%", pct: 50 }, { label: "±20%", pct: 20 }, { label: "±10%", pct: 10 }];
// The inline card on a pool page: tighter presets plus a range typed as two prices.
const PRESETS = [{ label: "±10%", pct: 10 }, { label: "±4%", pct: 4 }, { label: "±1.5%", pct: 1.5 }, { label: "Full", pct: 0 }];
const LN = Math.log(1.0001);
const sig = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(6)).toString() : "");
/** What the inline card needs to show prices before any wallet is connected. */
export interface LiveState { tick: number; sqrtPriceX96: string; invert: boolean }
const SLIPPAGE_BPS = 100n; // the pool may take up to 1% more than quoted if the price moves before mining

interface Plan { from: Hex; eth: Eth; steps: { label: string; tx: Tx }[]; need0: bigint; need1: bigint; max0: bigint; max1: bigint; lo: number; hi: number }
type Token = { address: string; symbol: string; decimals: number };

/** Opens a new Uniswap v4 or v3 position in this pool, or with `position` adds to that existing one, from the visitor's wallet. Every transaction is previewed before the wallet is asked. */
export function AddLiquidity({ poolId, poolKey, token0: raw0, token1: raw1, protocol = "v4", position, live }: { poolId: string; poolKey: PoolKey; token0: Token; token1: Token; protocol?: "v3" | "v4"; position?: { tokenId: string; owner: string; tickLower: number; tickUpper: number }; /** Renders as a card in the page, with a typed price range, instead of a button that opens a dialog. */ live?: LiveState }) {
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
  // Inline card: `preset` indexes PRESETS, or -1 when the two prices were typed by hand.
  const [preset, setPreset] = useState(0);
  const [minP, setMinP] = useState("");
  const [maxP, setMaxP] = useState("");
  const d0 = token0.decimals, d1 = token1.decimals;
  /** Price shown on the page (base in quote) for a tick, and back. */
  const shownAt = (tick: number) => { const p0 = Math.exp(tick * LN) * 10 ** (d0 - d1); return live?.invert ? 1 / p0 : p0; };
  const cur = live ? shownAt(live.tick) : null;
  const bounds = (pct: number, c: number): [number, number] => (live?.invert ? [c / (1 + pct / 100), c / (1 - pct / 100)] : [c * (1 - pct / 100), c * (1 + pct / 100)]);
  const pickPreset = (i: number) => {
    setPreset(i); reset();
    if (cur !== null && PRESETS[i].pct) { const [a, b] = bounds(PRESETS[i].pct, cur); setMinP(sig(a)); setMaxP(sig(b)); } else { setMinP(""); setMaxP(""); }
  };
  useEffect(() => { if (live) pickPreset(0); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const full = live ? preset >= 0 && PRESETS[preset].pct === 0 : false;
  /** The tick range for the inline card at pool tick `tick`; throws a message fit to show. */
  const liveTicks = (tick: number): [number, number] => {
    const sp = poolKey.tickSpacing;
    if (full) return [alignTick(-887272, sp), alignTick(887272, sp)];
    const a = Number(minP.replace(",", ".")), b = Number(maxP.replace(",", "."));
    if (!(a > 0) || !(b > 0)) throw new Error("Enter a minimum and a maximum price.");
    if (!(a < b)) throw new Error("The minimum price must be below the maximum price.");
    const c = shownAt(tick);
    // A shown price moves against the tick when the pair is quoted the other way round.
    const [lo, hi] = live?.invert ? [tick - Math.log(b / c) / LN, tick - Math.log(a / c) / LN] : [tick + Math.log(a / c) / LN, tick + Math.log(b / c) / LN];
    const tl = alignTick(Math.round(lo), sp), tu = alignTick(Math.round(hi), sp, true);
    if (tl >= tu) throw new Error("That range is narrower than one price step of this pool.");
    return [tl, tu];
  };
  const typed = (which: "min" | "max", v: string) => { (which === "min" ? setMinP : setMaxP)(v); setPreset(-1); reset(); };
  const nudge = (which: "min" | "max", dir: 1 | -1) => {
    if (cur === null) return;
    const now = Number((which === "min" ? minP : maxP).replace(",", ".")) || cur;
    typed(which, sig(Math.max(now + dir * cur * 0.005, cur * 1e-6)));
  };
  const off = (v: string) => { const n = Number(v.replace(",", ".")); return cur && n > 0 ? `${n >= cur ? "+" : ""}${(((n - cur) / cur) * 100).toFixed(2)}%` : ""; };
  // The chart beside the card draws the chosen range.
  useEffect(() => {
    if (!live) return;
    const a = Number(minP.replace(",", ".")), b = Number(maxP.replace(",", "."));
    window.dispatchEvent(new CustomEvent("hylq:range", { detail: full || !(a > 0) || !(b > a) ? null : { min: a, max: b } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minP, maxP, preset]);
  // What the other token comes to at the price the page loaded with; the wallet step recomputes it on chain.
  const paired = useMemo(() => {
    if (!live) return null;
    try {
      const want = parseUnits(amount.trim().replace(",", "."), (side === 0 ? token0 : token1).decimals);
      if (want <= 0n) return null;
      const [lo, hi] = liveTicks(live.tick);
      const HUGE = 1n << 120n, sq = BigInt(live.sqrtPriceX96);
      const need = amountsForLiquidity(sq, lo, hi, liquidityForAmounts(sq, lo, hi, side === 0 ? want : HUGE, side === 1 ? want : HUGE));
      return side === 0 ? need.amount1 : need.amount0;
    } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, side, minP, maxP, preset]);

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
      const typedRange = live && !position ? liveTicks(tick) : null;
      const lo = typedRange ? typedRange[0] : position ? position.tickLower : pct ? alignTick(tick + Math.round(Math.log(1 - pct / 100) / Math.log(1.0001)), sp) : alignTick(-887272, sp);
      const hi = typedRange ? typedRange[1] : position ? position.tickUpper : pct ? alignTick(tick + Math.round(Math.log(1 + pct / 100) / Math.log(1.0001)), sp, true) : alignTick(887272, sp);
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
  const planView = plan && (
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
  );
  if (live) {
    const mine = side === 0 ? token0 : token1, other = side === 0 ? token1 : token0;
    const frozen = busy || (plan !== null && done > 0);
    const box = (which: "min" | "max") => {
      const v = which === "min" ? minP : maxP;
      return (
        <div className="nx-field nx-price">
          <span className="nx-label">{which === "max" ? "Max." : "Min."} price</span>
          <span className="nx-row">
            {full ? <output className="nx-amount">{which === "min" ? "0" : "∞"}</output>
              : <input className="nx-amount" type="text" inputMode="decimal" aria-label={`${which === "max" ? "Maximum" : "Minimum"} price`} value={v} maxLength={30} disabled={frozen} onChange={(e) => typed(which, e.target.value)} />}
            {!full && <em>{off(v)}</em>}
            <span className="nx-step"><button type="button" aria-label="Lower" disabled={frozen || full} onClick={() => nudge(which, -1)}>−</button><button type="button" aria-label="Raise" disabled={frozen || full} onClick={() => nudge(which, 1)}>+</button></span>
          </span>
        </div>
      );
    };
    return (
      <section className="sw2 al2" aria-label="Add liquidity">
        <label className="nx-field">
          <span className="nx-label">You deposit</span>
          <span className="nx-row"><input className="nx-amount" type="text" inputMode="decimal" placeholder="0" value={amount} maxLength={40} disabled={frozen} onChange={(e) => { setAmount(e.target.value); reset(); }} />
            <button type="button" className="nx-token" disabled={frozen} onClick={(e) => { e.preventDefault(); setSide(side === 0 ? 1 : 0); reset(); }} aria-label={`Amount is in ${mine.symbol}. Switch to ${other.symbol}`}><TokenIcon address={mine.address} symbol={mine.symbol} size={24} /><b>{mine.symbol}</b></button></span>
        </label>
        <div className="nx-field">
          <span className="nx-label">Paired with about</span>
          <span className="nx-row"><output className="nx-amount">{paired !== null ? fmt(paired, other) : "0"}</output><span className="nx-token"><TokenIcon address={other.address} symbol={other.symbol} size={24} /><b>{other.symbol}</b></span></span>
        </div>
        <div className="sw-row nx-rangerow"><span>Price range</span>
          <div className="nx-seg" role="group" aria-label="Price range">{PRESETS.map((r, i) => <button key={r.label} type="button" aria-pressed={preset === i} disabled={frozen} onClick={() => pickPreset(i)}>{r.label}</button>)}<button type="button" aria-pressed={preset === -1} disabled={frozen} onClick={() => { setPreset(-1); reset(); }}>Custom</button></div>
        </div>
        {box("max")}
        {box("min")}
        {!plan && <button type="button" className="t-btn nx-cta" disabled={busy || !amount.trim()} onClick={quote}>{busy ? "Checking…" : amount.trim() ? "Preview deposit" : "Enter an amount"}</button>}
        {planView}
        <p className="cw-msg" role="status">{msg}</p>
      </section>
    );
  }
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
          {planView}
          <p className="cw-msg" role="status">{msg}</p>
        </div>
      </dialog>
    </>
  );
}
