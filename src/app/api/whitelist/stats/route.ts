import { loadWhitelist } from "@/lib/whitelist";
import { WHITELIST_CAP } from "@/lib/env";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const { ok, count, me } = await loadWhitelist();
  if (!ok) return json({ ok: false }, 503);
  return json({ count, cap: WHITELIST_CAP, me });
}
