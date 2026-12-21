import { NextResponse } from "next/server";
import { createPublicClient, decodeFunctionResult, http } from "viem";
import { db } from "@/lib/db";
import { quoteCall, quoterAbi } from "@/lib/terminal/swap-tx";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * What a swap of `amount` (smallest units of the token paid in) returns right now, asked from
 * Uniswap's v4 Quoter, so hook fees are included. Read-only: nothing here can move funds.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const pool = (q.get("pool") ?? "").toLowerCase();
  const side = q.get("zeroForOne");
  const amountText = q.get("amount") ?? "";
  if (!/^0x[0-9a-f]{64}$/.test(pool) || (side !== "1" && side !== "0") || !/^[0-9]{1,39}$/.test(amountText)) return bad("Bad request.");
  const amount = BigInt(amountText);
  if (amount <= 0n || amount >= 1n << 127n) return bad("Enter an amount above zero.");
  let row: { currency0: string; currency1: string; fee: number; tick_spacing: number; hooks: string } | undefined;
  try {
    const sql = await db();
    [row] = await sql<{ currency0: string; currency1: string; fee: number; tick_spacing: number; hooks: string }[]>`
      SELECT currency0, currency1, fee, tick_spacing, hooks FROM pools WHERE chain_id = 99901 AND pool_id = ${pool} AND protocol = 'v4'`;
  } catch { return bad("Data is not reachable right now.", 503); }
  if (!row) return bad("Unknown pool.", 404);
  const url = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
  const auth = process.env.ELYSIUM_RPC_AUTHORIZATION;
  const client = createPublicClient({ transport: http(url, { timeout: 6000, retryCount: 1, fetchOptions: auth ? { headers: { Authorization: auth } } : undefined }) });
  try {
    const call = quoteCall({ currency0: row.currency0 as `0x${string}`, currency1: row.currency1 as `0x${string}`, fee: row.fee, tickSpacing: row.tick_spacing, hooks: row.hooks as `0x${string}` }, side === "1", amount);
    const res = await client.call({ to: call.to, data: call.data });
    if (!res.data) throw new Error("empty");
    const [amountOut] = decodeFunctionResult({ abi: quoterAbi, functionName: "quoteExactInputSingle", data: res.data });
    return NextResponse.json({ ok: true, amountOut: amountOut.toString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // The quoter reverts when the pool cannot fill the trade (no liquidity that way, or a hook refuses it).
    return bad("This pool cannot fill that trade right now.", 422);
  }
}
