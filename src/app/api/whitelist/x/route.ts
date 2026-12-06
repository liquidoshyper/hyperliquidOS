import { claimResponse, json, sameOrigin } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { setMemberCookie } from "@/lib/session";
import { claimSpot } from "@/lib/whitelist";

export const dynamic = "force-dynamic";

/** Join with an X username. Not verified with X (no login), so it is rate limited more tightly. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: "Bad request." }, 403);
  const body = await req.json().catch(() => null);
  const raw = typeof body?.username === "string" ? body.username.trim().replace(/^@/, "") : "";
  if (!/^[A-Za-z0-9_]{1,15}$/.test(raw)) return json({ ok: false, error: "Enter a valid X username." }, 400);

  if (!(await rateLimit("x-ip", await clientIp(), 3, 3600))) {
    return json({ ok: false, error: "Too many attempts. Try again later." }, 429);
  }
  const result = await claimSpot("x", raw.toLowerCase(), `@${raw}`);
  if (result.status !== "full") await setMemberCookie(result.id);
  return claimResponse(result);
}
