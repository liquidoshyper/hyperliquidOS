"use client";
import { useState } from "react";
import { encodeDeployData, type Abi } from "viem";
import artifact from "@/lib/terminal/vault-artifact.json";
import { EXPLORER, short } from "@/lib/terminal/format";
import { PERMIT2, POSITION_MANAGER, STATE_VIEW } from "@/lib/terminal/vault-shared";
import { session } from "@/lib/terminal/wallet";

type Hex = `0x${string}`;
interface Props { poolKey: { currency0: Hex; currency1: Hex; fee: number; tickSpacing: number; hooks: Hex }; pair: string }
const RATES = [0, 500, 1000, 1500, 2000];

/** Sends the vault's creation transaction from the connected wallet. That wallet becomes the fee recipient. */
export function VaultDeploy({ poolKey, pair }: Props) {
  const [rate, setRate] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [from, setFrom] = useState("");
  const [hash, setHash] = useState("");
  const [address, setAddress] = useState("");

  async function deploy() {
    setBusy(true); setMsg("");
    try {
      const { eth, from } = await session();
      setFrom(from);
      const data = encodeDeployData({ abi: artifact.abi as Abi, bytecode: artifact.bytecode as Hex, args: [POSITION_MANAGER, STATE_VIEW, PERMIT2, poolKey, rate, `HYLQ Vault ${pair}`, `hv${pair.replace("/", "-")}`] });
      // The chain's own gas estimate doubles as the dry run: it fails when the deployment would revert.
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
      <fieldset className="al-set" disabled={busy || !!address}>
        <legend>Platform share of trading fees</legend>
        <div className="al-seg">{RATES.map((r) => <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)}>{r / 100}%</button>)}</div>
      </fieldset>
      <dl className="vt-facts">
        <div><dt>Pool</dt><dd>{pair} · full range</dd></div>
        <div><dt>Platform share</dt><dd>{rate / 100}% of the trading fees the vault collects, never of deposits</dd></div>
        <div><dt>Paid to</dt><dd>{from ? short(from) : "the wallet that deploys"}</dd></div>
        <div><dt>After deployment</dt><dd>Rate, recipient and code are fixed for good</dd></div>
      </dl>
      {address
        ? <div className="vt-done" role="status">
            <p className="al-done">Vault deployed.</p>
            <code className="vt-addr">{address}</code>
            <p><a className="t-btn" href={`/terminal/vaults/${address}`}>Open the vault</a> <a className="t-btn ghost" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></p>
          </div>
        : <button type="button" className="t-btn al-go" disabled={busy} onClick={deploy}>{busy ? "Working…" : "Deploy vault from my wallet"}</button>}
      <p className="cw-msg" role="status">{msg}{hash && !address && <> <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></>}</p>
    </div>
  );
}
