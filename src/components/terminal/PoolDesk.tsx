"use client";
import { useState } from "react";
import type { PoolKey } from "@/lib/terminal/liquidity-tx";
import { AddLiquidity, type LiveState } from "./AddLiquidity";
import { SwapPanel } from "./SwapPanel";

type Token = { address: string; symbol: string; decimals: number };

/** The action card on a pool page: one frame, two tabs. */
export function PoolDesk({ poolId, poolKey, protocol, token0, token1, base, quote, usd, live }: {
  poolId: string; poolKey: PoolKey; protocol: "v3" | "v4"; token0: Token; token1: Token; base: Token; quote: Token;
  usd: { base: number | null; quote: number | null }; live: LiveState | null;
}) {
  const [tab, setTab] = useState<"add" | "swap">(live ? "add" : "swap");
  return (
    <div className="nx-card nx-desk" id="trade">
      <div className="nx-seg nx-tabs" role="group" aria-label="Action">
        {live && <button type="button" aria-pressed={tab === "add"} onClick={() => setTab("add")}>Add liquidity</button>}
        <button type="button" aria-pressed={tab === "swap"} onClick={() => setTab("swap")}>Swap</button>
      </div>
      {tab === "add" && live
        ? <AddLiquidity live={live} protocol={protocol} poolId={poolId} poolKey={poolKey} token0={token0} token1={token1} />
        : <SwapPanel bare poolId={poolId} poolKey={poolKey} protocol={protocol} base={base} quote={quote} usd={usd} />}
    </div>
  );
}
