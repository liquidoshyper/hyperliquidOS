import { randomBytes } from "node:crypto";
import { getAddress, isAddress } from "viem";
import { airdropOpen } from "@/lib/airdrop";
import { db } from "@/lib/db";
import { json, sameOrigin } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

/** Step 1: a one-time message for the wallet to sign, proving the visitor controls the address. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  if (!airdropOpen()) return json({ ok: false, error: "Registration has closed." }, 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.address !== "string" || !isAddress(body.address, { strict: false })) {
    return json({ ok: false, error: "Invalid wallet address." }, 400);
  }
  if (!(await rateLimit("airdrop-ip", await clientIp(), 30, 3600))) {
    return json({ ok: false, error: "Too many attempts. Try again later." }, 429);
  }
  const address = getAddress(body.address);
  const nonce = randomBytes(16).toString("hex");
  const host = new URL(req.url).host;
  const message =
    `${host} wants you to register this wallet for the HYLQ whitelist airdrop:\n${address}\n\n` +
    `Signing is free. It sends no transaction and grants no approvals.\n\n` +
    `Nonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
  const sql = await db();
  await sql`INSERT INTO wallet_challenges (nonce, address, message, expires_at)
            VALUES (${nonce}, ${address.toLowerCase()}, ${message}, now() + interval '10 minutes')`;
  return json({ ok: true, nonce, message });
}
