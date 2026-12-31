import { NextResponse } from "next/server";
import { createPublicClient, decodeAbiParameters, http, keccak256, toBytes, type Hex } from "viem";
import { db } from "@/lib/db";
import { tooMany, underLimit } from "@/lib/limit";
import { FEE_RECIPIENT, SWAP_FEE_BIPS } from "@/lib/terminal/platform";

export const dynamic = "force-dynamic";
const out = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const V4_SWAP = keccak256(toBytes("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)"));
const V3_SWAP = keccak256(toBytes("Swap(address,address,int256,int256,uint160,uint128,int24)"));

function client() {
  const url = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
  const auth = process.env.ELYSIUM_RPC_AUTHORIZATION;
  return createPublicClient({ transport: http(url, { timeout: 8000, retryCount: 1, fetchOptions: auth ? { headers: { Authorization: auth } } : undefined }) });
}

/**
 * Counts one swap made through HYLQ. The browser only sends the transaction hash; everything that is
 * stored is read from the chain here. A swap counts as HYLQ's when its calldata pays the HYLQ fee to
 * the treasury, which only swaps built by this site do. Sizes come from the pool's own Swap event.
 */
export async function POST(req: Request) {
  if (!underLimit(req, "activity", 20)) return tooMany();
  let hash = "";
  try { hash = String((await req.json()).hash ?? "").toLowerCase(); } catch { return out({ ok: false }, 400); }
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return out({ ok: false }, 400);
  try {
    const c = client();
    const [tx, receipt] = await Promise.all([c.getTransaction({ hash: hash as Hex }), c.getTransactionReceipt({ hash: hash as Hex })]);
    if (receipt.status !== "success") return out({ ok: false, error: "not mined" }, 409);
    if (!tx.input.toLowerCase().includes(FEE_RECIPIENT.slice(2).toLowerCase())) return out({ ok: false, error: "not a HYLQ swap" }, 422);
    const sql = await db();
    let best: { usd: number; pool: string; pair: string } | null = null;
    for (const log of receipt.logs) {
      const t0 = log.topics[0];
      if (t0 !== V4_SWAP && t0 !== V3_SWAP) continue;
      const pool = (t0 === V4_SWAP ? log.topics[1] : log.address)?.toLowerCase();
      if (!pool) continue;
      const [a0, a1] = decodeAbiParameters(t0 === V4_SWAP ? [{ type: "int128" }, { type: "int128" }] : [{ type: "int256" }, { type: "int256" }], log.data);
      const [row] = await sql<{ s0: string | null; s1: string | null; p0: number | null; p1: number | null }[]>`
        SELECT t0.symbol AS s0, t1.symbol AS s1, (p0.usd_x36_per_raw / 1e36)::float8 AS p0, (p1.usd_x36_per_raw / 1e36)::float8 AS p1
        FROM pools p
        LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
        LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
        LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
        LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
        WHERE p.chain_id = 99901 AND p.pool_id = ${pool}`;
      if (!row) continue;
      const abs = (v: bigint) => Number(v < 0n ? -v : v);
      const usd = row.p0 !== null ? abs(a0) * row.p0 : row.p1 !== null ? abs(a1) * row.p1 : 0;
      if (!best || usd > best.usd) best = { usd, pool, pair: `${row.s0 ?? "?"} / ${row.s1 ?? "?"}` };
    }
    if (!best) return out({ ok: false, error: "no swap found" }, 422);
    const block = await c.getBlock({ blockNumber: receipt.blockNumber });
    await sql`
      INSERT INTO hylq_activity (kind, tx_hash, wallet, pool_id, pair, usd, fee_usd, at)
      VALUES ('swap', ${hash}, ${tx.from.toLowerCase()}, ${best.pool}, ${best.pair}, ${best.usd}, ${(best.usd * SWAP_FEE_BIPS) / 10_000}, to_timestamp(${Number(block.timestamp)}))
      ON CONFLICT (tx_hash) DO NOTHING`;
    return out({ ok: true });
  } catch { return out({ ok: false }, 503); }
}
