import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { enabledMethods, siteUrl } from "@/lib/env";
import { signValue } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!enabledMethods().x) return NextResponse.redirect(`${siteUrl()}/?wl=x-unavailable`, 303);
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  const url = new URL("https://x.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: process.env.X_CLIENT_ID!,
    redirect_uri: `${siteUrl()}/api/auth/x/callback`,
    scope: "users.read tweet.read",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();

  const res = NextResponse.redirect(url.toString(), 303);
  res.cookies.set("hylq_x_oauth", signValue(`${state}~${verifier}`), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/api/auth/x", maxAge: 600,
  });
  return res;
}
