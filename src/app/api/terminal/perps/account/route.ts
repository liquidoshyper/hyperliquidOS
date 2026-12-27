import { NextResponse } from "next/server";
import { perpAccount } from "@/lib/terminal/perps";

export const dynamic = "force-dynamic";

// Balance of one address on Hyperliquid TESTNET. Public data: anyone can read any address there.
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const a = await perpAccount(address);
  if (!a) return NextResponse.json({ error: "upstream" }, { status: 502 });
  return NextResponse.json({ address: address.toLowerCase(), network: "hyperliquid-testnet", ...a }, { headers: { "cache-control": "private, max-age=10" } });
}
