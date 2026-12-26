import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Sends a token row's Swap link to the swap card of that token's deepest pool (?to=add: to that pool's page), or to its pool list when none is priced. */
export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  const address = (await ctx.params).address.toLowerCase();
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url), 307);
  if (!/^0x[0-9a-f]{40}$/.test(address)) return to("/terminal/tokens");
  try {
    const sql = await db();
    const rows = await sql<{ pool_id: string }[]>`
      SELECT p.pool_id FROM pools p JOIN pool_stats s ON s.chain_id = p.chain_id AND s.pool_id = p.pool_id
      WHERE p.chain_id = 99901 AND (p.currency0 = ${address} OR p.currency1 = ${address}) AND s.tvl_ref_usd IS NOT NULL
      ORDER BY s.tvl_ref_usd DESC LIMIT 1`;
    // ?to=add lands on the same pool's page, where Add liquidity sits at the top.
    if (rows[0]) return to(new URL(req.url).searchParams.get("to") === "add" ? `/terminal/pools/${rows[0].pool_id}` : `/terminal/swap?pool=${rows[0].pool_id}`);
  } catch { /* fall through to the list */ }
  return to(`/terminal/pools?token=${address}`);
}
