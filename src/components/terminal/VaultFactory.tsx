"use client";
import { useState } from "react";
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, parseAbi, type Abi } from "viem";
import artifact from "@/lib/terminal/vault-factory-artifact.json";
import { EXPLORER, short } from "@/lib/terminal/format";
import { PERMIT2, POSITION_MANAGER, STATE_VIEW } from "@/lib/terminal/vault-shared";
import { dryRun, mined, sendTx, session } from "@/lib/terminal/wallet";

type Hex = `0x${string}`;
type Key = { currency0: Hex; currency1: Hex; fee: number; tickSpacing: number; hooks: Hex };
const factoryAbi = parseAbi([
  "function createVault((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key) returns (address vault)",
  "function vaultOf(bytes32 poolId) view returns (address)",
]);

/** Creates the vault of one pool through the factory. Anyone can press it; the pool gets exactly one vault. */
export function CreateVault({ factory, poolId, poolKey, label = "Create vault" }: { factory: Hex; poolId: string; poolKey: Key; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [vault, setVault] = useState("");

  async function create() {
    setBusy(true); setMsg("");
    try {
      const { eth, from } = await session();
      const existing = async () => {
        const out = (await eth.request({ method: "eth_call", params: [{ to: factory, data: encodeFunctionData({ abi: factoryAbi, functionName: "vaultOf", args: [poolId as Hex] }) }, "latest"] })) as Hex;
        const a = decodeFunctionResult({ abi: factoryAbi, functionName: "vaultOf", data: out }).toLowerCase();
        return /^0x0{40}$/.test(a) ? "" : a;
      };
      const had = await existing();
      if (had) { setVault(had); return; }
      const tx = { to: factory, data: encodeFunctionData({ abi: factoryAbi, functionName: "createVault", args: [poolKey] }), value: 0n };
      if (!(await dryRun(eth, from, tx))) throw new Error("The chain rejected this in a dry run. Nothing was sent.");
      setMsg("Confirm in your wallet.");
      let hash: string;
      try { hash = await sendTx(eth, from, tx); } catch { throw new Error("The transaction was not sent."); }
      setMsg("Waiting for the transaction to be mined…");
      if (!(await mined(eth, hash))) throw new Error("The transaction has not been mined yet. Check it in the explorer.");
      const made = await existing();
      if (!made) throw new Error("The transaction failed on chain.");
      setVault(made); setMsg("");
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  if (vault) return <a className="t-btn" href={`/terminal/vaults/${vault}`}>Open vault</a>;
  return (
    <span className="vt-create">
      <button type="button" className="t-btn ghost" disabled={busy} onClick={create}>{busy ? "Working…" : label}</button>
      {msg && <span className="cw-msg" role="status">{msg}</span>}
    </span>
  );
}

/** Sends the factory's creation transaction. The deploying wallet gets no rights; the share goes to `recipient`. */
export function FactoryDeploy({ recipient, feeBps }: { recipient: Hex; feeBps: number }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [hash, setHash] = useState("");
  const [address, setAddress] = useState("");

  async function deploy() {
    setBusy(true); setMsg("");
    try {
      const { eth, from } = await session();
      const data = encodeDeployData({ abi: artifact.abi as Abi, bytecode: artifact.bytecode as Hex, args: [POSITION_MANAGER, STATE_VIEW, PERMIT2, recipient, feeBps] });
      let gas: bigint;
      try { gas = BigInt((await eth.request({ method: "eth_estimateGas", params: [{ from, data }] })) as string); }
      catch { throw new Error("The chain rejected this deployment in a dry run. Nothing was sent."); }
      setMsg("Confirm the deployment in your wallet.");
      let tx: string;
      try { tx = (await eth.request({ method: "eth_sendTransaction", params: [{ from, data, gas: "0x" + ((gas * 12n) / 10n).toString(16) }] })) as string; }
      catch { throw new Error("The deployment was not sent."); }
      setHash(tx); setMsg("Waiting for the transaction to be mined…");
      const end = Date.now() + 120_000;
      while (Date.now() < end) {
        const r = (await eth.request({ method: "eth_getTransactionReceipt", params: [tx] }).catch(() => null)) as { status?: string; contractAddress?: string } | null;
        if (r) {
          if (r.status !== "0x1" || !r.contractAddress) throw new Error("The deployment transaction failed on chain.");
          setAddress(r.contractAddress.toLowerCase()); setMsg(""); return;
        }
        await new Promise((ok) => setTimeout(ok, 1200));
      }
      throw new Error("The transaction has not been mined yet. Check it in the explorer.");
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="vt-card">
      <dl className="vt-facts">
        <div><dt>Creates</dt><dd>One vault per Uniswap v4 pool, with or without a hook, on anyone&apos;s request</dd></div>
        <div><dt>Platform share</dt><dd>{feeBps / 100}% of the trading fees each vault collects, never of deposits</dd></div>
        <div><dt>Paid to</dt><dd>{short(recipient)}</dd></div>
        <div><dt>After deployment</dt><dd>Rate, recipient and code are fixed for good</dd></div>
      </dl>
      {address
        ? <div className="vt-done" role="status">
            <p className="al-done">Factory deployed.</p>
            <code className="vt-addr">{address}</code>
            <p><a className="t-btn ghost" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></p>
          </div>
        : <button type="button" className="t-btn al-go" disabled={busy} onClick={deploy}>{busy ? "Working…" : "Deploy factory from my wallet"}</button>}
      <p className="cw-msg" role="status">{msg}{hash && !address && <> <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></>}</p>
    </div>
  );
}
