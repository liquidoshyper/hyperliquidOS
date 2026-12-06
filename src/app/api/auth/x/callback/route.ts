import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { siteUrl } from "@/lib/env";
import { setMemberCookie, unsign } from "@/lib/session";
import { claimSpot } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const home = (q: string) => NextResponse.redirect(`${siteUrl()}/?${q}`, 303);
  const params = new URL(req.url).searchParams;
  const jar = await cookies();
  const saved = unsign(jar.get("hylq_x_oauth")?.value);
  jar.delete({ name: "hylq_x_oauth", path: "/api/auth/x" });
  if (params.get("error")) return home("wl=x-cancelled");

  const [state, verifier] = saved?.split("~") ?? [];
  const code = params.get("code");
  if (!state || !verifier || !code || params.get("state") !== state) return home("wl=x-failed");

  const basic = Buffer.from(`${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`).toString("base64");
  const tokenRes = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, code_verifier: verifier,
      redirect_uri: `${siteUrl()}/api/auth/x/callback`, client_id: process.env.X_CLIENT_ID!,
    }),
  });
  if (!tokenRes.ok) { console.error("X token", tokenRes.status, await tokenRes.text()); return home("wl=x-failed"); }
  const { access_token } = await tokenRes.json();

  const meRes = await fetch("https://api.x.com/2/users/me", { headers: { Authorization: `Bearer ${access_token}` } });
  if (!meRes.ok) { console.error("X users/me", meRes.status, await meRes.text()); return home("wl=x-failed"); }
  const { data } = await meRes.json();
  if (!data?.id) return home("wl=x-failed");

  // Token is used once to read the account id and is not stored.
  const result = await claimSpot("x", String(data.id), data.username ? `@${data.username}` : null);
  if (result.status === "full") return home("wl=full");
  await setMemberCookie(result.id);
  return home("wl=joined");
}
