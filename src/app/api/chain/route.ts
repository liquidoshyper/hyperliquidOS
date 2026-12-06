import { json } from "@/lib/http";

export const revalidate = 0;

const RPC = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
let cache: { at: number; body: unknown } | null = null;

/** Latest Elysium block, read live from the public RPC. Cached 5 s. */
export async function GET() {
  if (cache && Date.now() - cache.at < 5000) return json(cache.body);
  try {
    const call = (method: string) => fetch(RPC, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] }),
      signal: AbortSignal.timeout(3000), cache: "no-store",
    }).then((r) => r.json());
    const [block, chain] = await Promise.all([call("eth_blockNumber"), call("eth_chainId")]);
    const chainId = parseInt(chain.result, 16);
    if (chainId !== 99901) throw new Error(`unexpected chain ${chainId}`);
    const body = { ok: true, chainId, block: parseInt(block.result, 16) };
    cache = { at: Date.now(), body };
    return json(body);
  } catch {
    return json({ ok: false }, 503);
  }
}
