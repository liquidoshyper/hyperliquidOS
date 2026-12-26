import { AIRDROP_DEADLINE, airdropOpen, airdropStatus } from "@/lib/airdrop";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Public. It never links a wallet to an X account: only the spot, and whether an X code step applies. */
export async function GET(req: Request) {
  const a = (new URL(req.url).searchParams.get("address") ?? "").toLowerCase();
  const s = await airdropStatus(/^0x[0-9a-f]{40}$/.test(a) ? a : null);
  return json({ ok: s.ok, open: airdropOpen(), deadline: AIRDROP_DEADLINE, registered: s.registered, members: s.members, mine: s.mine ? { spot: s.mine.spot, x: s.mine.code !== null } : null }, s.ok ? 200 : 503);
}
