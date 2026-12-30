import { NextResponse } from "next/server";
import { listPositions } from "@/lib/terminal/positions";
import { tooMany, underLimit } from "@/lib/limit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!underLimit(req, "positions", 30)) return tooMany();
  try {
    const out = await listPositions(new URL(req.url).searchParams.get("owner") ?? "");
    if (!out) return NextResponse.json({ ok: false, error: "owner must be a 0x address" }, { status: 400 });
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
