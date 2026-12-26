"use client";
import { useMemo, useRef, useState } from "react";
import type { PoolKey } from "@/lib/terminal/liquidity-tx";
import { short } from "@/lib/terminal/format";
import { SwapPanel } from "./SwapPanel";
import { TokenIcon } from "./TokenIcon";

type Token = { address: string; symbol: string; decimals: number };
export interface PickToken { address: string; symbol: string; priceUsd: number | null; tvlRefUsd: number }
interface PoolLite { poolId: string; token0: { address: string }; token1: { address: string }; tvlRefUsd: number }

/**
 * The Trade screen: the swap card plus a token picker. Every swap runs in one pool, so picking a token
 * finds the largest pool that trades it against the other side and opens the card on that pool.
 */
export function SwapDesk({ poolId, poolKey, protocol, base, quote, usd, side, tokens }: {
  poolId: string; poolKey: PoolKey; protocol: "v3" | "v4"; base: Token; quote: Token;
  usd: { base: number | null; quote: number | null }; side: "buy" | "sell"; tokens: PickToken[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [which, setWhich] = useState<"pay" | "receive">("pay");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  // Which token sits on which side right now.
  const payNow = side === "buy" ? quote : base, receiveNow = side === "buy" ? base : quote;
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return tokens.filter((t) => !n || t.symbol.toLowerCase().includes(n) || t.address.startsWith(n)).slice(0, 60);
  }, [q, tokens]);

  async function choose(addr: string) {
    setBusy(addr); setMsg("");
    try {
      const other = (which === "pay" ? receiveNow : payNow).address.toLowerCase();
      if (addr === other) { // picking the token already on the other side just turns the pair around
        window.location.href = `/terminal/swap?pool=${poolId}&pay=${which === "pay" ? addr : receiveNow.address}`;
        return;
      }
      const res = await fetch(`/api/terminal/pools?token=${addr}&sort=tvl&pageSize=50`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; rows?: PoolLite[] } | null;
      const rows = body?.ok && body.rows ? body.rows : [];
      if (!rows.length) { setMsg("No pool trades that token yet."); return; }
      const has = (p: PoolLite, a: string) => p.token0.address === a || p.token1.address === a;
      // Keep the other side when a pool pairs the two; otherwise open the token's largest pool.
      const hit = rows.find((p) => has(p, other)) ?? rows[0];
      const partner = hit.token0.address === addr ? hit.token1.address : hit.token0.address;
      window.location.href = `/terminal/swap?pool=${hit.poolId}&pay=${which === "pay" ? addr : partner}`;
    } catch { setMsg("Could not load pools. Try again."); }
    finally { setBusy(""); }
  }

  return (
    <>
      <SwapPanel poolId={poolId} poolKey={poolKey} protocol={protocol} base={base} quote={quote} usd={usd} initialSide={side}
        onPick={(w) => { setWhich(w); setQ(""); setMsg(""); dialog.current?.showModal(); }} />
      <dialog ref={dialog} className="cw tp" aria-label="Choose a token" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="cw-box">
          <div className="cw-head"><h2>{which === "pay" ? "Token to pay" : "Token to receive"}</h2><button type="button" className="cw-x" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
          <input className="tp-q" type="search" placeholder="Symbol or address" value={q} maxLength={60} autoComplete="off" spellCheck={false} aria-label="Search tokens" onChange={(e) => setQ(e.target.value)} />
          <ul className="tp-list">
            {shown.map((t) => (
              <li key={t.address}><button type="button" disabled={busy !== ""} onClick={() => choose(t.address)}>
                <TokenIcon address={t.address} symbol={t.symbol} size={30} />
                <span><b>{t.symbol}</b><em>{t.address === "0x0000000000000000000000000000000000000000" ? "Native HYPE" : short(t.address, 6, 4)}</em></span>
                <i>{busy === t.address ? "Opening…" : t.priceUsd !== null ? "$" + (t.priceUsd >= 1 ? t.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 2 }) : t.priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 4 })) : ""}</i>
              </button></li>
            ))}
            {shown.length === 0 && /^0x[0-9a-f]{40}$/.test(q.trim().toLowerCase()) && (
              <li><button type="button" disabled={busy !== ""} onClick={() => choose(q.trim().toLowerCase())}>
                <TokenIcon address={q.trim().toLowerCase()} symbol="?" size={30} />
                <span><b>Use this address</b><em>{short(q.trim().toLowerCase(), 6, 4)}</em></span><i>{busy ? "Opening…" : ""}</i>
              </button></li>
            )}
            {shown.length === 0 && !/^0x[0-9a-f]{40}$/.test(q.trim().toLowerCase()) && <li className="tp-none">No token matches. Paste the token&apos;s contract address here to open its largest pool.</li>}
          </ul>
          <p className="cw-msg" role="status">{msg}</p>
        </div>
      </dialog>
    </>
  );
}
