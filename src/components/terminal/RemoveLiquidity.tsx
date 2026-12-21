"use client";
import { useState } from "react";
import { decodeFunctionResult, encodeFunctionData, formatUnits, pad, parseAbi, toHex } from "viem";
import { buildDecreaseV3, POSITION_MANAGER, V3_POSITION_MANAGER, v3ManagerAbi, v3PoolAbi } from "@/lib/terminal/collect";
import { EXPLORER, short } from "@/lib/terminal/format";
import { amountsForLiquidity, buildDecrease, type Hex, STATE_VIEW, stateViewAbi, type Tx } from "@/lib/terminal/liquidity-tx";
import { dryRun, type Eth, mined, readCall, sendTx, session } from "@/lib/terminal/wallet";

const info = parseAbi(["function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 a, uint256 b)"]);
type Token = { address: string; symbol: string; decimals: number };
type Step = { at: "idle" | "pick" | "busy" } | { at: "preview"; eth: Eth; from: Hex; tx: Tx; out0: bigint; out1: bigint; pct: number } | { at: "sent"; hash: string } | { at: "error"; text: string };

/** Withdraws part or all of a position's liquidity to the owner's wallet, with a dry run and a preview first. */
export function RemoveLiquidity(p: { tokenId: string; owner: string; poolId: string; tickLower: number; tickUpper: number; token0: Token; token1: Token; protocol?: "v3" | "v4" }) {
  const [step, setStep] = useState<Step>({ at: "idle" });
  const fmt = (v: bigint, t: Token) => Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumSignificantDigits: 6 });

  async function prepare(pct: number) {
    setStep({ at: "busy" });
    try {
      const { eth, from } = await session();
      if (from !== p.owner.toLowerCase()) throw new Error(`Connect the wallet that owns this position (${short(p.owner)}).`);
      let sqrtP: bigint, liquidity: bigint;
      if (p.protocol === "v3") {
        // A v3 pool's id is its own address; the position's liquidity sits on the NFT.
        sqrtP = decodeFunctionResult({ abi: v3PoolAbi, functionName: "slot0", data: await readCall(eth, p.poolId as Hex, encodeFunctionData({ abi: v3PoolAbi, functionName: "slot0" })) })[0];
        liquidity = decodeFunctionResult({ abi: v3ManagerAbi, functionName: "positions", data: await readCall(eth, V3_POSITION_MANAGER, encodeFunctionData({ abi: v3ManagerAbi, functionName: "positions", args: [BigInt(p.tokenId)] })) })[7];
      } else {
        const salt = pad(toHex(BigInt(p.tokenId)), { size: 32 });
        sqrtP = decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [p.poolId as Hex] })) })[0];
        liquidity = decodeFunctionResult({ abi: info, functionName: "getPositionInfo", data: await readCall(eth, STATE_VIEW, encodeFunctionData({ abi: info, functionName: "getPositionInfo", args: [p.poolId as Hex, POSITION_MANAGER, p.tickLower, p.tickUpper, salt] })) })[0];
      }
      const part = (liquidity * BigInt(pct)) / 100n;
      if (part <= 0n) throw new Error("This position has no liquidity left.");
      const out = amountsForLiquidity(sqrtP, p.tickLower, p.tickUpper, part);
      // Accept up to 1% less than quoted if the price moves before mining; below that the transaction reverts.
      const min = (v: bigint) => (v * 99n) / 100n;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
      const tx = p.protocol === "v3"
        ? buildDecreaseV3({ tokenId: BigInt(p.tokenId), liquidity: part, amount0Min: min(out.amount0), amount1Min: min(out.amount1), recipient: from, deadline })
        : buildDecrease({ tokenId: BigInt(p.tokenId), liquidity: part, amount0Min: min(out.amount0), amount1Min: min(out.amount1), currency0: p.token0.address as Hex, currency1: p.token1.address as Hex, recipient: from, deadline });
      if (!(await dryRun(eth, from, tx))) throw new Error("The dry run failed, so nothing was sent.");
      setStep({ at: "preview", eth, from, tx, out0: out.amount0, out1: out.amount1, pct });
    } catch (e) { setStep({ at: "error", text: e instanceof Error ? e.message : "Something went wrong. Nothing was sent." }); }
  }

  async function send(s: Extract<Step, { at: "preview" }>) {
    setStep({ at: "busy" });
    try {
      let h: string;
      try { h = await sendTx(s.eth, s.from, s.tx); } catch { throw new Error("The transaction was not sent."); }
      if (!(await mined(s.eth, h))) throw new Error("The transaction failed or was not mined in time. Check your wallet.");
      setStep({ at: "sent", hash: h });
    } catch (e) { setStep({ at: "error", text: e instanceof Error ? e.message : "Something went wrong." }); }
  }

  if (step.at === "sent") return <div className="t-sub" role="status">Removed. <a href={`${EXPLORER}/tx/${step.hash}`} target="_blank" rel="noreferrer">View transaction</a></div>;
  if (step.at === "preview") return (
    <div className="t-collect" role="group" aria-label={`Remove liquidity from position ${p.tokenId}`}>
      <div>Remove {step.pct}%: about <b>{fmt(step.out0, p.token0)} {p.token0.symbol} and {fmt(step.out1, p.token1)} {p.token1.symbol}</b>, plus earned fees, to {short(step.from)}.</div>
      <div className="t-sub">Reverts if either amount comes out more than 1% lower. No token approval.</div>
      <button type="button" className="t-btn" onClick={() => send(step)}>Confirm in wallet</button>
      <button type="button" className="t-btn ghost" onClick={() => setStep({ at: "idle" })}>Cancel</button>
    </div>
  );
  if (step.at === "pick") return (
    <div className="t-collect" role="group" aria-label="How much to remove">
      {[25, 50, 100].map((n) => <button key={n} type="button" className="t-btn ghost" onClick={() => prepare(n)}>{n}%</button>)}
      <button type="button" className="t-btn ghost" onClick={() => setStep({ at: "idle" })}>Cancel</button>
    </div>
  );
  return (
    <div className="t-collect">
      <button type="button" className="t-btn ghost" disabled={step.at === "busy"} onClick={() => setStep({ at: "pick" })}>{step.at === "busy" ? "Working…" : "Remove liquidity"}</button>
      {step.at === "error" && <div className="t-sub" role="status">{step.text}</div>}
    </div>
  );
}
