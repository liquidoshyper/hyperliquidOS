import type { Metadata } from "next";
import { Shell } from "@/components/terminal/Shell";
import { getStatus, listTokens, type Status } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "HYLQ Terminal — Uniswap v4 pools on Elysium",
  description: "Pool analytics for Uniswap v4 on Elysium, read from the chain by HYLQ's own indexer.",
};

const OFFLINE: Status = { ready: false, block: null, blockTime: null, lagSeconds: null, statsReady: false };

export default async function TerminalLayout({ children }: { children: React.ReactNode }) {
  const [status, tokens] = await Promise.all([getStatus().catch(() => OFFLINE), listTokens({ sort: "tvl", pageSize: 40 }).catch(() => ({ rows: [] }))]);
  // The price strip shows tokens that hold real value in pools, so a copied symbol with dust behind it stays out.
  const ticker = tokens.rows.filter((t) => t.priceUsd !== null && t.priceUsd > 0 && t.symbol && t.tvlRefUsd >= 500).slice(0, 24)
    .map((t) => ({ address: t.address, symbol: t.symbol as string, priceUsd: t.priceUsd as number }));
  return <Shell status={status} ticker={ticker}>{children}</Shell>;
}
