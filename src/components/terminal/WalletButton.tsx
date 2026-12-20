"use client";
import { useState } from "react";

type Eth = { request: (a: { method: string }) => Promise<unknown> };

/** Reads the address from a browser wallet and opens its positions. Nothing is signed or sent. */
export function WalletButton() {
  const [msg, setMsg] = useState("");
  return (
    <>
      <button type="button" className="t-btn ghost" onClick={async () => {
        const eth = (window as unknown as { ethereum?: Eth }).ethereum;
        if (!eth) { setMsg("No browser wallet found. Paste an address instead."); return; }
        try {
          const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
          if (accounts?.[0]) window.location.href = `/terminal/positions?owner=${accounts[0].toLowerCase()}`;
        } catch { setMsg("The wallet did not share an address."); }
      }}>Use my wallet</button>
      <span className="t-muted" role="status">{msg}</span>
    </>
  );
}
