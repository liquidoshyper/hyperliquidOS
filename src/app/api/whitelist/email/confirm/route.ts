import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { setMemberCookie } from "@/lib/session";
import { claimSpot } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const home = (q: string) => NextResponse.redirect(`${siteUrl()}/?${q}`, 303);
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return home("wl=invalid");

  const sql = await db();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const [row] = await sql`
    UPDATE email_confirmations SET used_at = now()
    WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > now()
    RETURNING email`;
  if (!row) return home("wl=expired");

  const result = await claimSpot("email", row.email);
  if (result.status === "full") return home("wl=full");
  await setMemberCookie(result.id);
  return home("wl=joined");
}
