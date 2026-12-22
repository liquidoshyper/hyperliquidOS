import { NextResponse } from "next/server";
import { listVaults } from "@/lib/terminal/vault";

export const dynamic = "force-dynamic";

let memo: { at: number; body: unknown } | null = null;

/** Every HYLQ vault: the listed ones and the ones made through the factory. Read from the chain, kept for 30 seconds. */
export async function GET() {
  try {
    if (!memo || Date.now() - memo.at > 30_000) memo = { at: Date.now(), body: { ok: true, vaults: await listVaults() } };
    return NextResponse.json(memo.body, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
