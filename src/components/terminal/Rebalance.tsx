"use client";
import { useRef, useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, pad, parseAbi, toHex } from "viem";
import { buildDecreaseV3, buildMintV3, POSITION_MANAGER, V3_POSITION_MANAGER, v3PoolAbi } from "@/lib/terminal/collect";
import { EXPLORER, short } from "@/lib/terminal/format";
import { alignTick, amountsForLiquidity, buildApprovals, buildDecrease, buildMint, erc20Abi, type Hex, liquidityForAmounts, PERMIT2, permit2Abi, type PoolKey, rebalanceSwap, STATE_VIEW, stateViewAbi, type Tx } from "@/lib/terminal/liquidity-tx";
import { buildSwap, buildSwapV3, UNIVERSAL_ROUTER } from "@/lib/terminal/swap-tx";
import { dryRun, type Eth, mined, readCall, sendTx, session } from "@/lib/terminal/wallet";

const NATIVE = "0x0000000000000000000000000000000000000000";
const RANGES = [{ label: "±10%", pct: 10 }, { label: "±20%", pct: 20 }, { label: "±50%", pct: 50 }, { label: "Full range", pct: 0 }];
const info = parseAbi(["function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 a, uint256 b)"]);
const poolLiq = parseAbi(["function liquidity() view returns (uint128)", "function getLiquidity(bytes32 poolId) view returns (uint128)"]);
const v3Extra = parseAbi(["function tickSpacing() view returns (int24)", "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)"]);
type Token = { address: string; symbol: string; decimals: number };
type Stage = "remove" | "swap" | "mint";
const STAGES: { key: Stage; label: string }[] = [{ key: "remove", label: "Remove the old position" }, { key: "swap", label: "Swap to the new range's mix" }, { key: "mint", label: "Open the new position" }];
interface Run { eth: Eth; from: Hex; stage: Stage; steps: { label: string; tx: Tx }[]; done: number; have0: bigint; have1: bigint; lo: number; hi: number; note: string }

/** What a swap of `amount` returns right now, from Uniswap's Quoter through this site's read-only quote route. */
async function fetchQuote(poolId: string, zeroForOne: boolean, amount: bigint): Promise<bigint> {
  const res = await fetch(`/api/terminal/quote?pool=${poolId}&zeroForOne=${zeroForOne ? 1 : 0}&amount=${amount}`, { cache: "no-store" });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; amountOut?: string; error?: string } | null;
  if (!body?.ok || !body.amountOut) throw new Error(body?.error ?? "No quote right now.");
  return BigInt(body.amountOut);
}

/**
 * Moves a Uniswap v4 or v3 position to a new range around the current price, in three stages the wallet confirms
 * one transaction at a time: remove everything, swap part of it so both tokens match the new range, open the
 * new position. Each stage is planned from the chain's state at that moment, and what does not fit stays in the wallet.
 * On v3 the pool id is the pool's address, tokens move as ERC-20s throughout (WHYPE stays WHYPE), and the new
 * position is a new NFT from the v3 position manager.
 */
export function Rebalance(p: { protocol?: "v3" | "v4"; tokenId: string; owner: string; poolId: string; poolKey: PoolKey; tickLower: number; tickUpper: number; token0: Token; token1: Token }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [range, setRange] = useState(1);
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hash, setHash] = useState("");
  const [finished, setFinished] = useState(false);
  const fmt = (v: bigint, t: Token) => Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumSignificantDigits: 6 });
  const both = (a: bigint, b: bigint) => `${fmt(a, p.token0)} ${p.token0.symbol} + ${fmt(b, p.token1)} ${p.token1.symbol}`;
  const soon = () => BigInt(Math.floor(Date.now() / 1000) + 900);
  const v3 = p.protocol === "v3";
  const slot0 = async (eth: Eth): Promise<readonly [bigint, number, ...unknown[]]> => v3
    ? decodeFunctionResult({ abi: v3PoolAbi, functionName: "slot0", data: await readCall(eth, p.poolId, encodeFunctionData({ abi: v3PoolAbi, functionName: "slot0" })) })
    : decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [p.poolId as Hex] })) });
  const allowance = async (eth: Eth, token: string, owner: Hex, spender: string) => decodeFunctionResult({ abi: erc20Abi, functionName: "allowance", data: await readCall(eth, token, encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [owner, spender as Hex] })) });
  const permit = async (eth: Eth, token: string, owner: Hex, spender: Hex) => decodeFunctionResult({ abi: permit2Abi, functionName: "allowance", data: await readCall(eth, PERMIT2, encodeFunctionData({ abi: permit2Abi, functionName: "allowance", args: [owner, token as Hex, spender] })) });

  /** Permit2 approvals `spender` still needs to move `amount` of `t`; none for native HYPE. */
  async function approvals(eth: Eth, from: Hex, t: Token, amount: bigint, spender: Hex, who: string) {
    const steps: Run["steps"] = [];
    if (t.address.toLowerCase() === NATIVE || amount === 0n) return steps;
    const ap = buildApprovals(t.address as Hex, amount, Math.floor(Date.now() / 1000) + 1800, spender);
    if ((await allowance(eth, t.address, from, PERMIT2)) < amount) steps.push({ label: `Allow Permit2 to move up to ${fmt(amount, t)} ${t.symbol}`, tx: ap.erc20 });
    const a2 = await permit(eth, t.address, from, spender);
    if (a2[0] < amount || a2[1] < Math.floor(Date.now() / 1000) + 300) steps.push({ label: `Allow ${who} to use that ${t.symbol} for 30 minutes`, tx: ap.permit2 });
    return steps;
  }

  async function start() {
    setBusy(true); setMsg(""); setHash(""); setFinished(false);
    try {
      const { eth, from } = await session();
      if (from !== p.owner.toLowerCase()) throw new Error(`Connect the wallet that owns this position (${short(p.owner)}).`);
      const [sqrtP, tick] = await slot0(eth);
      let liquidity: bigint, sp = p.poolKey.tickSpacing;
      if (v3) {
        liquidity = decodeFunctionResult({ abi: v3Extra, functionName: "positions", data: await readCall(eth, V3_POSITION_MANAGER, encodeFunctionData({ abi: v3Extra, functionName: "positions", args: [BigInt(p.tokenId)] })) })[7];
        sp = decodeFunctionResult({ abi: v3Extra, functionName: "tickSpacing", data: await readCall(eth, p.poolId, encodeFunctionData({ abi: v3Extra, functionName: "tickSpacing" })) });
      } else {
        const salt = pad(toHex(BigInt(p.tokenId)), { size: 32 });
        [liquidity] = decodeFunctionResult({ abi: info, functionName: "getPositionInfo", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: info, functionName: "getPositionInfo", args: [p.poolId as Hex, POSITION_MANAGER, p.tickLower, p.tickUpper, salt] })) });
      }
      if (liquidity <= 0n) throw new Error("This position has no liquidity left.");
      // The swap stage trades in this same pool after the position is gone, so the pool needs liquidity of its own.
      if (tick >= p.tickLower && tick < p.tickUpper) {
        const active = v3
          ? decodeFunctionResult({ abi: poolLiq, functionName: "liquidity", data: await readCall(eth, p.poolId, encodeFunctionData({ abi: poolLiq, functionName: "liquidity" })) })
          : decodeFunctionResult({ abi: poolLiq, functionName: "getLiquidity", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: poolLiq, functionName: "getLiquidity", args: [p.poolId as Hex] })) });
        if (liquidity * 2n >= active) throw new Error("This position is most of the pool's active liquidity, so the pool could not fill the swap a rebalance needs. Use Remove liquidity, then Add liquidity with the new range.");
      }
      const pct = RANGES[range].pct;
      const lo = pct ? alignTick(tick + Math.round(Math.log(1 - pct / 100) / Math.log(1.0001)), sp) : alignTick(-887272, sp);
      const hi = pct ? alignTick(tick + Math.round(Math.log(1 + pct / 100) / Math.log(1.0001)), sp, true) : alignTick(887272, sp);
      if (lo === p.tickLower && hi === p.tickUpper) throw new Error("The position already has this range.");
      const out = amountsForLiquidity(sqrtP, p.tickLower, p.tickUpper, liquidity);
      // The removal reverts below 99% of the quote, so the later stages may count on at least that much.
      const min = (v: bigint) => (v * 99n) / 100n;
      const tx: Tx = v3
        ? buildDecreaseV3({ tokenId: BigInt(p.tokenId), liquidity, amount0Min: min(out.amount0), amount1Min: min(out.amount1), recipient: from, deadline: soon() })
        : buildDecrease({ tokenId: BigInt(p.tokenId), liquidity, amount0Min: min(out.amount0), amount1Min: min(out.amount1), currency0: p.token0.address as Hex, currency1: p.token1.address as Hex, recipient: from, deadline: soon() });
      if (!(await dryRun(eth, from, tx))) throw new Error("The dry run failed, so nothing was sent.");
      setRun({ eth, from, stage: "remove", steps: [{ label: "Remove all liquidity and fees", tx }], done: 0, have0: min(out.amount0), have1: min(out.amount1), lo, hi, note: `Removes about ${both(out.amount0, out.amount1)} to ${short(from)}.` });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong. Nothing was sent."); }
    finally { setBusy(false); }
  }

  /** Plans the swap from the pool's state now; skips it when the tokens already match the new range closely. */
  async function planSwap(r: Run): Promise<Run> {
    const [sqrtP] = await slot0(r.eth);
    const swap = rebalanceSwap(sqrtP, r.lo, r.hi, r.have0, r.have1);
    if (!swap) return planMint({ ...r, note: "The removed tokens already match the new range, so no swap is needed." });
    const { zeroForOne, amountIn } = swap;
    const tin = zeroForOne ? p.token0 : p.token1, tout = zeroForOne ? p.token1 : p.token0;
    const quoted = await fetchQuote(p.poolId, zeroForOne, amountIn);
    if (quoted <= 0n) throw new Error("This pool cannot fill the swap right now. Your tokens are in your wallet.");
    const minOut = (quoted * 99n) / 100n;
    const steps = await approvals(r.eth, r.from, tin, amountIn, UNIVERSAL_ROUTER, "Uniswap's router");
    steps.push({ label: `Swap ${fmt(amountIn, tin)} ${tin.symbol} for about ${fmt(quoted, tout)} ${tout.symbol}`, tx: v3
      ? buildSwapV3({ tokenIn: tin.address as Hex, tokenOut: tout.address as Hex, fee: p.poolKey.fee, amountIn, minOut, deadline: soon(), keepWrapped: true })
      : buildSwap({ key: p.poolKey, zeroForOne, amountIn, minOut, deadline: soon() }) });
    return { ...r, stage: "swap", steps, done: 0, have0: zeroForOne ? r.have0 - amountIn : r.have0 + minOut, have1: zeroForOne ? r.have1 + minOut : r.have1 - amountIn, note: `Swaps ${fmt(amountIn, tin)} ${tin.symbol} in this pool; at least ${fmt(minOut, tout)} ${tout.symbol} comes back or it reverts.` };
  }

  /** Plans the new position from what the earlier stages guaranteed, keeping 2% aside so the 1% price room always fits. */
  async function planMint(r: Run): Promise<Run> {
    const [sqrtP] = await slot0(r.eth);
    const liquidity = liquidityForAmounts(sqrtP, r.lo, r.hi, (r.have0 * 98n) / 100n, (r.have1 * 98n) / 100n);
    if (liquidity <= 0n) throw new Error("The price moved outside the new range. Your tokens are in your wallet: use Add liquidity on the pool page.");
    const need = amountsForLiquidity(sqrtP, r.lo, r.hi, liquidity);
    const max0 = need.amount0 + need.amount0 / 100n + 1n, max1 = need.amount1 + need.amount1 / 100n + 1n;
    let steps: Run["steps"];
    if (v3) {
      steps = [];
      for (const [t, max] of [[p.token0, max0], [p.token1, max1]] as const) {
        if (max > 0n && (await allowance(r.eth, t.address, r.from, V3_POSITION_MANAGER)) < max) steps.push({ label: `Allow the v3 position manager to move up to ${fmt(max, t)} ${t.symbol}`, tx: { to: t.address as Hex, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [V3_POSITION_MANAGER, max] }), value: 0n } });
      }
      steps.push({ label: "Open the new position", tx: buildMintV3({ token0: p.token0.address as Hex, token1: p.token1.address as Hex, fee: p.poolKey.fee, tickLower: r.lo, tickUpper: r.hi, amount0Desired: max0, amount1Desired: max1, amount0Min: (need.amount0 * 99n) / 100n, amount1Min: (need.amount1 * 99n) / 100n, recipient: r.from, deadline: soon(), value: 0n }) });
    } else {
      steps = [...(await approvals(r.eth, r.from, p.token0, max0, POSITION_MANAGER, "the PositionManager")), ...(await approvals(r.eth, r.from, p.token1, max1, POSITION_MANAGER, "the PositionManager"))];
      steps.push({ label: "Open the new position", tx: buildMint({ key: p.poolKey, tickLower: r.lo, tickUpper: r.hi, liquidity, amount0Max: max0, amount1Max: max1, owner: r.from, deadline: soon() }) });
    }
    return { ...r, stage: "mint", steps, done: 0, note: `Deposits about ${both(need.amount0, need.amount1)} (at most ${both(max0, max1)}). Anything left over stays in your wallet.` };
  }

  async function next() {
    if (!run) return;
    const step = run.steps[run.done];
    setBusy(true); setMsg("");
    try {
      // Dry run each transaction right before it is sent; a failing one never reaches the wallet.
      if (!(await dryRun(run.eth, run.from, step.tx))) throw new Error(run.stage === "remove" ? "The dry run failed, so nothing was sent." : "The dry run failed, so this step was not sent. Your tokens are in your wallet; the price may have moved.");
      let h: string;
      try { h = await sendTx(run.eth, run.from, step.tx); } catch { throw new Error("The transaction was not sent."); }
      setMsg("Waiting for the transaction to be mined…");
      if (!(await mined(run.eth, h))) throw new Error("The transaction failed or was not mined in time. Check your wallet.");
      setHash(h); setMsg("");
      let r: Run = { ...run, done: run.done + 1 };
      if (r.done >= r.steps.length) {
        if (r.stage === "remove") r = await planSwap(r);
        else if (r.stage === "swap") r = await planMint(r);
        else setFinished(true);
      }
      setRun(r);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  const at = run ? STAGES.findIndex((s) => s.key === run.stage) : -1;
  return (
    <>
      <button type="button" className="t-btn ghost" onClick={() => dialog.current?.showModal()}>Rebalance</button>
      <dialog ref={dialog} className="cw al" aria-label="Rebalance position" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="cw-box">
          <div className="cw-head"><h2>Rebalance</h2><button type="button" className="cw-x" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
          <p className="cw-lead">{p.token0.symbol} / {p.token1.symbol}, position #{p.tokenId}. Moves it to a new range around the current price. Your wallet confirms every step.</p>
          <fieldset className="al-set" disabled={busy || run !== null}>
            <legend>New price range</legend>
            <div className="al-seg">{RANGES.map((r, i) => <button key={r.label} type="button" aria-pressed={range === i} onClick={() => setRange(i)}>{r.label}</button>)}</div>
          </fieldset>
          {!run && <button type="button" className="t-btn al-go" disabled={busy} onClick={start}>{busy ? "Checking…" : "Preview"}</button>}
          {run && (
            <div className="al-plan">
              <ol>{STAGES.map((s, i) => <li key={s.key} className={finished || i < at ? "ok" : i === at ? "now" : ""}>{s.label}</li>)}</ol>
              {finished
                ? <p className="al-done" role="status">Position moved. <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></p>
                : <>
                  <p className="rb-note">{run.note}</p>
                  <button type="button" className="t-btn al-go" disabled={busy} onClick={next}>{busy ? "Working…" : `${run.steps[run.done].label}: confirm in wallet`}</button>
                </>}
            </div>
          )}
          <p className="cw-msg" role="status">{msg}</p>
        </div>
      </dialog>
    </>
  );
}
