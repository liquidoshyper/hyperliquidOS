import { NextResponse } from "next/server";
import { getOverview, getStatus } from "@/lib/terminal/data";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getStatus();
    const overview = status.ready ? await getOverview() : null;
    return NextResponse.json({ ok: true, status, overview }, { headers: { "Cache-Control": "public, max-age=5" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
