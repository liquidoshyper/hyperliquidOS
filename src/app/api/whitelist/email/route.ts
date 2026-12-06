import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { normalizeEmail, sendConfirmationEmail } from "@/lib/email";
import { enabledMethods, siteUrl } from "@/lib/env";
import { json, sameOrigin } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  if (!enabledMethods().email) return json({ ok: false, error: "Email sign-up is not available yet." }, 503);

  const body = await req.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  if (!email) return json({ ok: false, error: "Enter a valid email address." }, 400);

  const ip = await clientIp();
  if (!(await rateLimit("email-ip", ip, 5, 3600)) || !(await rateLimit("email-addr", email, 3, 3600))) {
    return json({ ok: false, error: "Too many attempts. Try again later." }, 429);
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const sql = await db();
  await sql`INSERT INTO email_confirmations (token_hash, email, expires_at)
            VALUES (${tokenHash}, ${email}, now() + interval '24 hours')`;

  try {
    await sendConfirmationEmail(email, `${siteUrl()}/api/whitelist/email/confirm?token=${token}`);
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: "Could not send the email. Try again." }, 502);
  }
  // Same answer whether or not the address is already on the list, so addresses can't be probed.
  return json({ ok: true, status: "pending" });
}
