import "server-only";
import { createHmac } from "node:crypto";
import { db } from "./db";
import { sessionSecret } from "./env";

/** Registration closes at this moment. After it, the list is final and the claim step follows. */
export const AIRDROP_DEADLINE = "2027-01-21T00:00:00Z";
export const AIRDROP_POOL_USD = 5000;
export const airdropOpen = () => Date.now() < Date.parse(AIRDROP_DEADLINE);

/**
 * The code a member who joined with an X username posts from that X account, so the team can see
 * that the account really chose this wallet. It is tied to both, so a code cannot be reused for another wallet.
 */
export function xCode(memberId: number | string, address: string): string {
  const mac = createHmac("sha256", sessionSecret()).update(`airdrop:${memberId}:${address}`).digest("hex");
  return `HYLQ-${mac.slice(0, 8).toUpperCase()}`;
}

export type RegisterResult =
  | { status: "registered" | "already"; spot: number; address: string; code: string | null; handle: string | null }
  | { status: "need_username" }
  | { status: "not_found" }
  | { status: "taken"; spot: number; code: string | null; handle: string | null }
  | { status: "wallet_used" };

const LOCK_KEY = 4_995_902;

/**
 * Registers `address` (lowercase, ownership already proven by signature) for a whitelist member.
 * A member who joined with a wallet is matched by that wallet. A member who joined with an X
 * username names it; that link cannot be proven without an X login, so the first wallet holds the
 * spot and any later, different wallet is recorded as a conflict for review instead of replacing it.
 */
export async function registerWallet(address: string, username: string | null): Promise<RegisterResult> {
  const sql = await db();
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
    const [mine] = await tx`
      SELECT w.address, m.id, m.spot, m.method, m.display FROM airdrop_wallets w JOIN whitelist_members m ON m.id = w.member_id
      WHERE w.address = ${address} AND w.status = 'registered'`;
    if (mine) return { status: "already", spot: mine.spot, address, ...proof(mine, address) } as const;

    let [member] = await tx`SELECT id, spot, method, display FROM whitelist_members WHERE method = 'wallet' AND identifier = ${address}`;
    if (!member) {
      if (!username) return { status: "need_username" } as const;
      [member] = await tx`SELECT id, spot, method, display FROM whitelist_members WHERE method = 'x' AND identifier = ${username}`;
      if (!member) return { status: "not_found" } as const;
    }
    const [held] = await tx`SELECT address FROM airdrop_wallets WHERE member_id = ${member.id} AND status = 'registered'`;
    if (held) {
      await tx`INSERT INTO airdrop_wallets (member_id, address, status) VALUES (${member.id}, ${address}, 'conflict') ON CONFLICT DO NOTHING`;
      return { status: "taken", spot: member.spot, ...proof(member, address) } as const;
    }
    await tx`INSERT INTO airdrop_wallets (member_id, address, status) VALUES (${member.id}, ${address}, 'registered')
             ON CONFLICT (member_id, address) DO UPDATE SET status = 'registered'`;
    return { status: "registered", spot: member.spot, address, ...proof(member, address) } as const;
  }) as Promise<RegisterResult>;
}

/** X members get a code to post; wallet members are proven by the signature alone. */
function proof(member: Record<string, unknown>, address: string) {
  return member.method === "x" ? { code: xCode(String(member.id), address), handle: (member.display as string | null) ?? null } : { code: null, handle: null };
}

/** How many members have registered, and whether this address is one of them. Never throws. */
export async function airdropStatus(address: string | null): Promise<{ ok: boolean; registered: number; members: number; mine: { spot: number; code: string | null; handle: string | null } | null }> {
  try {
    const sql = await db();
    const [{ registered, members }] = await sql`
      SELECT (SELECT COUNT(*)::int FROM airdrop_wallets WHERE status = 'registered') AS registered,
             (SELECT COUNT(*)::int FROM whitelist_members) AS members`;
    let mine: { spot: number; code: string | null; handle: string | null } | null = null;
    if (address) {
      const [row] = await sql`
        SELECT m.id, m.spot, m.method, m.display FROM airdrop_wallets w JOIN whitelist_members m ON m.id = w.member_id
        WHERE w.address = ${address} AND w.status = 'registered'`;
      if (row) mine = { spot: row.spot, ...proof(row, address) };
    }
    return { ok: true, registered, members, mine };
  } catch (e) {
    console.error("airdrop status unavailable:", e);
    return { ok: false, registered: 0, members: 0, mine: null };
  }
}
