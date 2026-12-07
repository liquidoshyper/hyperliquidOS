import "server-only";
import { db } from "./db";
import { WHITELIST_CAP } from "./env";
import { readMemberId } from "./session";

export type Method = "email" | "wallet" | "x";
export type ClaimResult =
  | { status: "joined" | "already"; id: number; spot: number; method: Method }
  | { status: "full" };

const LOCK_KEY = 4_995_901; // any constant; serializes spot assignment

/**
 * Atomically claims a spot. A transaction-scoped advisory lock serializes all claims,
 * so the cap of 1,000 can never be exceeded and spot numbers never collide.
 * The same identity claiming twice gets its existing spot back.
 */
export async function claimSpot(method: Method, identifier: string, display?: string | null): Promise<ClaimResult> {
  const sql = await db();
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
    const existing = await tx`SELECT id, spot FROM whitelist_members WHERE method = ${method} AND identifier = ${identifier}`;
    if (existing.length) {
      return { status: "already", id: Number(existing[0].id), spot: existing[0].spot, method } as const;
    }
    const [{ taken }] = await tx`SELECT COALESCE(MAX(spot), 0)::int AS taken FROM whitelist_members`;
    if (taken >= WHITELIST_CAP) return { status: "full" } as const;
    const [row] = await tx`
      INSERT INTO whitelist_members (spot, method, identifier, display)
      VALUES (${taken + 1}, ${method}, ${identifier}, ${display ?? null})
      RETURNING id, spot`;
    return { status: "joined", id: Number(row.id), spot: row.spot, method } as const;
  }) as Promise<ClaimResult>;
}

export async function countMembers(): Promise<number> {
  const sql = await db();
  const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM whitelist_members`;
  return n;
}

export async function getMember(id: number) {
  const sql = await db();
  const rows = await sql`SELECT spot, method FROM whitelist_members WHERE id = ${id}`;
  return rows.length ? { spot: rows[0].spot as number, method: rows[0].method as Method } : null;
}

/** Count and the visitor's own entry for page rendering. Never throws: a database problem returns ok=false. */
export async function loadWhitelist(): Promise<{ ok: boolean; count: number; me: { spot: number; method: Method } | null }> {
  try {
    const [count, memberId] = await Promise.all([countMembers(), readMemberId()]);
    const me = memberId ? await getMember(memberId) : null;
    return { ok: true, count, me };
  } catch (e) {
    console.error("whitelist unavailable:", e);
    return { ok: false, count: 0, me: null };
  }
}
