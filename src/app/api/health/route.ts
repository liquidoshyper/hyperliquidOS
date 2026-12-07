import { db } from "@/lib/db";
import { enabledMethods, siteUrl } from "@/lib/env";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Setup check. Reports what is configured and whether the database answers. Never returns secret values. */
export async function GET() {
  const dbUrl = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL;
  let database = "ok";
  if (!dbUrl) database = "DATABASE_URL is not set";
  else if (!/^postgres(ql)?:\/\//.test(dbUrl.trim())) database = "DATABASE_URL does not start with postgresql://";
  else {
    try { const sql = await db(); await sql`SELECT 1`; }
    catch (e) { const err = e as { code?: string; message?: string }; database = `cannot connect (${err.code || "error"})`; console.error("health db:", e); }
  }
  const secret = process.env.SESSION_SECRET;
  const sessionSecret = !secret ? "SESSION_SECRET is not set" : secret.length < 32 ? "SESSION_SECRET is shorter than 32 characters" : "ok";
  const ok = database === "ok" && sessionSecret === "ok";
  return json({
    ok, database, sessionSecret,
    // The public address is not a secret; showing it confirms which domain links and redirects use.
    siteUrl: siteUrl(),
    adminToken: process.env.ADMIN_TOKEN ? "set" : "not set",
    emailSignup: enabledMethods().email ? "on" : "off (Resend keys not set)",
  }, ok ? 200 : 503);
}
