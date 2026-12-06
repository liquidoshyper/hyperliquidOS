import { countMembers, getMember } from "@/lib/whitelist";
import { readMemberId } from "@/lib/session";
import { WHITELIST_CAP } from "@/lib/env";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const [count, memberId] = await Promise.all([countMembers(), readMemberId()]);
  const me = memberId ? await getMember(memberId) : null;
  return json({ count, cap: WHITELIST_CAP, me });
}
