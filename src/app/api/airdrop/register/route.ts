import { isHex, verifyMessage } from "viem";
import { airdropOpen, registerWallet } from "@/lib/airdrop";
import { db } from "@/lib/db";
import { json, sameOrigin } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

/** Step 2: the signed message comes back, and the wallet is stored against the member's whitelist spot. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  if (!airdropOpen()) return json({ ok: false, error: "Registration has closed." }, 403);
  const body = await req.json().catch(() => null);
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  const signature = body?.signature;
  const rawName = typeof body?.username === "string" ? body.username.trim().replace(/^@/, "") : "";
  if (!/^[0-9a-f]{32}$/.test(nonce) || typeof signature !== "string" || !isHex(signature)) return json({ ok: false, error: "Bad request." }, 400);
  if (rawName && !/^[A-Za-z0-9_]{1,15}$/.test(rawName)) return json({ ok: false, error: "Enter a valid X username." }, 400);
  // Naming an X username is the one step that cannot be proven, so guessing names is limited hard.
  if (rawName && !(await rateLimit("airdrop-x-ip", await clientIp(), 5, 3600))) return json({ ok: false, error: "Too many attempts. Try again later." }, 429);

  const sql = await db();
  const [ch] = await sql`
    UPDATE wallet_challenges SET used_at = now()
    WHERE nonce = ${nonce} AND used_at IS NULL AND expires_at > now() AND message LIKE '%whitelist airdrop%'
    RETURNING address, message`;
  if (!ch) return json({ ok: false, error: "Signature request expired. Try again." }, 400);
  const valid = await verifyMessage({ address: ch.address, message: ch.message, signature }).catch(() => false);
  if (!valid) return json({ ok: false, error: "Signature could not be verified." }, 401);

  const r = await registerWallet(ch.address, rawName ? rawName.toLowerCase() : null);
  switch (r.status) {
    case "registered": case "already": return json({ ok: true, status: r.status, spot: r.spot, code: r.code, handle: r.handle });
    case "need_username": return json({ ok: false, need: "username", error: "This wallet is not on the whitelist. If you joined with an X username, enter it to link this wallet." }, 404);
    case "not_found": return json({ ok: false, need: "username", error: "That X username is not on the whitelist." }, 404);
    case "taken": return json({
      ok: false, code: r.code, handle: r.handle,
      error: r.code
        ? `Whitelist spot #${r.spot} already has a different wallet registered. If that was not you, post the code below from ${r.handle ?? "your X account"} and the team will review it.`
        : `Whitelist spot #${r.spot} already has a wallet registered.`,
    }, 409);
    default: return json({ ok: false, error: "This wallet is already registered." }, 409);
  }
}
