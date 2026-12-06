import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** CSV export of the whitelist. Call with header `Authorization: Bearer <ADMIN_TOKEN>`. */
export async function GET(req: Request) {
  const expected = process.env.ADMIN_TOKEN;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok = !!expected && expected.length >= 24 && given.length === expected.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return new Response("Not found", { status: 404 });

  const sql = await db();
  const rows = await sql`SELECT spot, method, identifier, display, created_at FROM whitelist_members ORDER BY spot`;
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = ["spot,method,identifier,display,created_at",
    ...rows.map((r) => [r.spot, r.method, r.identifier, r.display, new Date(r.created_at).toISOString()].map(esc).join(","))].join("\n");
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="hylq-whitelist.csv"', "Cache-Control": "no-store" },
  });
}
