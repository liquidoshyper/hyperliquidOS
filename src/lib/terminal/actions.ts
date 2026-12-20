import "server-only";
import { headers } from "next/headers";
import { getStatus } from "./data";

// Netlify deploy previews of this site always show wallet actions, so they can be tried before hylq.fi gets them.
const PREVIEW_HOST = /^deploy-preview-\d+--hyperliquidos\.netlify\.app$/;

/**
 * Whether pages may offer wallet transactions (collect fees, add and remove liquidity).
 * On hylq.fi they switch on by themselves once the indexer has caught up with the chain,
 * because before that the page's numbers describe an old block. ACTIONS_DISABLED=1 turns them off again.
 */
export async function actionsEnabled(): Promise<boolean> {
  if (process.env.ACTIONS_DISABLED === "1") return false;
  if (process.env.COLLECT_FEES_ENABLED === "1") return true;
  const h = await headers();
  if (PREVIEW_HOST.test((h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase())) return true;
  const s = await getStatus();
  return s.ready && s.lagSeconds !== null && s.lagSeconds < 600;
}
