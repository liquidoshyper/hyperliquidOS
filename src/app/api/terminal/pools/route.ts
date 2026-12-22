import { NextResponse } from "next/server";
import { listPools, type PoolSort } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  try {
    const out = await listPools({
      sort: (u.get("sort") ?? "tvl") as PoolSort, q: u.get("q") ?? "", token: u.get("token") ?? "", protocol: (u.get("protocol") ?? undefined) as "v3" | "v4" | undefined,
      page: parseInt(u.get("page") ?? "1", 10) || 1, pageSize: parseInt(u.get("pageSize") ?? "25", 10) || 25,
    });
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "public, max-age=15" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
