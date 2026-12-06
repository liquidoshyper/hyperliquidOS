import { randomBytes } from "node:crypto";
import { getAddress, isAddress } from "viem";
import { db } from "@/lib/db";
import { json, sameOrigin } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.address !== "string" || !isAddress(body.address, { strict: false })) {
    return json({ ok: false, error: "Invalid wallet address." }, 400);
  }
  if (!(await rateLimit("wallet-ip", await clientIp(), 20, 3600))) {
    return json({ ok: false, error: "Too many attempts. Try again later." }, 429);
  }
  const address = getAddress(body.address);
  const nonce = randomBytes(16).toString("hex");
  const host = new URL(req.url).host;
  const message =
    `${host} wants you to join the HYLQ whitelist with your wallet:\n${address}\n\n` +
    `Signing is free. It sends no transaction and grants no approvals.\n\n` +
    `Nonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
  const sql = await db();
  await sql`INSERT INTO wallet_challenges (nonce, address, message, expires_at)
            VALUES (${nonce}, ${address.toLowerCase()}, ${message}, now() + interval '10 minutes')`;
  return json({ ok: true, nonce, message });
}
