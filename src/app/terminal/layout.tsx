import type { Metadata } from "next";
import { Shell } from "@/components/terminal/Shell";
import { getStatus, type Status } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "HYLQ Terminal — Uniswap v4 pools on Elysium",
  description: "Pool analytics for Uniswap v4 on Elysium, read from the chain by HYLQ's own indexer.",
};

const OFFLINE: Status = { ready: false, block: null, blockTime: null, lagSeconds: null, statsReady: false };

export default async function TerminalLayout({ children }: { children: React.ReactNode }) {
  const status = await getStatus().catch(() => OFFLINE);
  return <Shell status={status}>{children}</Shell>;
}
