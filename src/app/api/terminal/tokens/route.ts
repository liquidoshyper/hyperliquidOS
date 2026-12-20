import { NextResponse } from "next/server";
import { listTokens, type TokenSort } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  try {
    const out = await listTokens({ sort: (u.get("sort") ?? "tvl") as TokenSort, page: parseInt(u.get("page") ?? "1", 10) || 1, pageSize: parseInt(u.get("pageSize") ?? "25", 10) || 25 });
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
