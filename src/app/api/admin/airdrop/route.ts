import { timingSafeEqual } from "node:crypto";
import { xCode } from "@/lib/airdrop";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** CSV of registered airdrop wallets, conflicts included. Call with header `Authorization: Bearer <ADMIN_TOKEN>`. */
export async function GET(req: Request) {
  const expected = process.env.ADMIN_TOKEN;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok = !!expected && expected.length >= 24 && given.length === expected.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return new Response("Not found", { status: 404 });

  const sql = await db();
  const rows = await sql`
    SELECT m.id, m.spot, m.method, m.display, w.address, w.status, w.created_at
    FROM airdrop_wallets w JOIN whitelist_members m ON m.id = w.member_id ORDER BY m.spot, w.created_at`;
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = ["spot,joined_with,x_username,address,status,x_code,registered_at",
    ...rows.map((r) => [r.spot, r.method, r.display, r.address, r.status, r.method === "x" ? xCode(r.id, r.address) : "", new Date(r.created_at).toISOString()].map(esc).join(","))].join("\n");
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="hylq-airdrop-wallets.csv"', "Cache-Control": "no-store" },
  });
}
