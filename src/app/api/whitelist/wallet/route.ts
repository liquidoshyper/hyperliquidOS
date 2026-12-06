import { isHex, verifyMessage } from "viem";
import { db } from "@/lib/db";
import { claimResponse, json, sameOrigin } from "@/lib/http";
import { setMemberCookie } from "@/lib/session";
import { claimSpot } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  const body = await req.json().catch(() => null);
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  const signature = body?.signature;
  if (!/^[0-9a-f]{32}$/.test(nonce) || typeof signature !== "string" || !isHex(signature)) {
    return json({ ok: false, error: "Bad request." }, 400);
  }

  const sql = await db();
  const [ch] = await sql`
    UPDATE wallet_challenges SET used_at = now()
    WHERE nonce = ${nonce} AND used_at IS NULL AND expires_at > now()
    RETURNING address, message`;
  if (!ch) return json({ ok: false, error: "Signature request expired. Try again." }, 400);

  const valid = await verifyMessage({ address: ch.address, message: ch.message, signature }).catch(() => false);
  if (!valid) return json({ ok: false, error: "Signature could not be verified." }, 401);

  const result = await claimSpot("wallet", ch.address);
  if (result.status !== "full") await setMemberCookie(result.id);
  return claimResponse(result);
}
