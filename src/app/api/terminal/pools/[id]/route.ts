import { NextResponse } from "next/server";
import { getPool } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const pool = await getPool((await params).id);
    if (!pool) return NextResponse.json({ ok: false, error: "Pool not found" }, { status: 404 });
    return NextResponse.json({ ok: true, pool }, { headers: { "Cache-Control": "public, max-age=10" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
