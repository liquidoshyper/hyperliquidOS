"use client";
import { useState } from "react";
import { buildCollect, buildCollectV3, ELYSIUM_CHAIN_ID, POSITION_MANAGER, V3_POSITION_MANAGER } from "@/lib/terminal/collect";
import { EXPLORER, short } from "@/lib/terminal/format";
import { resolveProvider } from "@/lib/terminal/wallet";

type Step =
  | { at: "idle" | "checking" | "sending" }
  | { at: "preview"; tx: { from: string; to: string; data: string; value: string } }
  | { at: "sent"; hash: string }
  | { at: "error"; text: string };

const CHAIN_HEX = "0x" + ELYSIUM_CHAIN_ID.toString(16);

/**
 * Collects one position's earned fees. The wallet is asked for an address, the transaction is dry-run
 * against the chain, the person sees exactly what will be sent, and only then is the wallet asked to sign.
 */
export function CollectButton(props: { tokenId: string; owner: string; currency0: string; currency1: string; fees: string; protocol?: "v3" | "v4" }) {
  const [step, setStep] = useState<Step>({ at: "idle" });
  const fail = (text: string) => setStep({ at: "error", text });

  async function prepare() {
    const eth = await resolveProvider();
    if (!eth) return fail("No browser wallet found.");
    setStep({ at: "checking" });
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const from = accounts?.[0]?.toLowerCase();
      if (!from) return fail("The wallet did not share an address.");
      if (from !== props.owner.toLowerCase()) return fail(`Connect the wallet that owns this position (${short(props.owner)}).`);
      if (((await eth.request({ method: "eth_chainId" })) as string).toLowerCase() !== CHAIN_HEX) {
        try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }); }
        catch { return fail("Switch the wallet to Elysium and try again."); }
      }
      const built = props.protocol === "v3"
        ? buildCollectV3({ tokenId: BigInt(props.tokenId), recipient: from as `0x${string}` })
        : buildCollect({
            tokenId: BigInt(props.tokenId),
            currency0: props.currency0 as `0x${string}`,
            currency1: props.currency1 as `0x${string}`,
            recipient: from as `0x${string}`,
            deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
          });
      const tx = { from, to: built.to, data: built.data, value: "0x0" };
      // Dry run: if the chain would reject it, stop before the wallet is ever asked to sign.
      try { await eth.request({ method: "eth_call", params: [tx, "latest"] }); }
      catch { return fail("The dry run failed, so nothing was sent."); }
      setStep({ at: "preview", tx });
    } catch { fail("The wallet request was cancelled."); }
  }

  async function send(tx: { from: string; to: string; data: string; value: string }) {
    const eth = await resolveProvider();
    if (!eth) return fail("No browser wallet found.");
    setStep({ at: "sending" });
    try { setStep({ at: "sent", hash: (await eth.request({ method: "eth_sendTransaction", params: [tx] })) as string }); }
    catch { fail("The transaction was not sent."); }
  }

  if (step.at === "sent") return <div className="t-sub" role="status">Sent. <a href={`${EXPLORER}/tx/${step.hash}`} target="_blank" rel="noreferrer">View transaction</a></div>;
  if (step.at === "preview") return (
    <div className="t-collect" role="group" aria-label={`Collect fees from position ${props.tokenId}`}>
      <div>Collect about <b>{props.fees}</b> to {short(step.tx.from)}.</div>
      <div className="t-sub">Sent to Uniswap {props.protocol === "v3" ? `v3 position manager ${short(V3_POSITION_MANAGER)}` : `v4 PositionManager ${short(POSITION_MANAGER)}`}. No token approval, no HYPE sent besides gas, liquidity stays in place.</div>
      <button type="button" className="t-btn" onClick={() => send(step.tx)}>Confirm in wallet</button>
      <button type="button" className="t-btn ghost" onClick={() => setStep({ at: "idle" })}>Cancel</button>
    </div>
  );
  const busy = step.at === "checking" || step.at === "sending";
  return (
    <div className="t-collect">
      <button type="button" className="t-btn ghost" disabled={busy} onClick={prepare}>{step.at === "checking" ? "Checking…" : step.at === "sending" ? "Waiting for wallet…" : "Collect fees"}</button>
      {step.at === "error" && <div className="t-sub" role="status">{step.text}</div>}
    </div>
  );
}
