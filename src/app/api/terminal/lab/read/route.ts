import { NextResponse } from "next/server";
import { READS } from "@/lib/terminal/precompiles";
import { runRead } from "@/lib/terminal/precompile-run";
import { tooMany, underLimit } from "@/lib/limit";

export const dynamic = "force-dynamic";

/** One precompile read on Elysium testnet: ?id=markPx&a=3 (one `a` per input, in order). eth_call only. */
export async function GET(req: Request) {
  if (!underLimit(req, "lab-read", 240)) return tooMany();
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const spec = READS.find((r) => r.id === id);
  if (!spec) return NextResponse.json({ ok: false, answer: "unknown read" }, { status: 400 });
  const args = q.getAll("a").slice(0, spec.inputs.length).map((a) => a.slice(0, 600));
  return NextResponse.json(await runRead(id, args), { headers: { "cache-control": "no-store" } });
}
