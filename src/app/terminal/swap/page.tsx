import { notFound } from "next/navigation";
import { SwapDesk } from "@/components/terminal/SwapDesk";
import { PoolTable } from "@/components/terminal/parts";
import { actionsEnabled } from "@/lib/terminal/actions";
import { getPool, listPools, listTokens } from "@/lib/terminal/data";
import { feeLabel, REFERENCE_TOKENS, short } from "@/lib/terminal/format";
import { HYLQ_POOL } from "@/lib/terminal/tokenomics";
import { DEFAULT_VAULT_POOL } from "@/lib/terminal/vault-shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Swap · HYLQ Terminal" };

export default async function SwapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").trim().toLowerCase();
  const wanted = one(sp.pool);
  // Without a pool in the address the card opens on HYLQ, and on the deepest HYPE/USDC pool if that one cannot be read.
  const p = /^0x[0-9a-f]{40,64}$/.test(wanted) ? await getPool(wanted) : (await getPool(HYLQ_POOL).catch(() => null)) ?? (await getPool(DEFAULT_VAULT_POOL));
  if (!p) notFound();
  const [actions, tokens, top] = await Promise.all([actionsEnabled(), listTokens({ sort: "tvl", pageSize: 300 }), listPools({ sort: "volume", pageSize: 6 })]);
  const { token0: t0, token1: t1 } = p;
  const invert = REFERENCE_TOKENS.has(t0.address) && !REFERENCE_TOKENS.has(t1.address);
  const base = invert ? t1 : t0, quote = invert ? t0 : t1;
  const pay = one(sp.pay);
  const side = pay === base.address ? "sell" : "buy";
  const ready = actions && base.decimals !== null && quote.decimals !== null;
  const poolKey = { currency0: t0.address as `0x${string}`, currency1: t1.address as `0x${string}`, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks as `0x${string}` };
  return (
    <div className="nx-center">
      {ready ? (
        <SwapDesk key={p.poolId + side} poolId={p.poolId} poolKey={poolKey} protocol={p.protocol} side={side}
          base={{ address: base.address, symbol: base.symbol || "token", decimals: base.decimals! }} quote={{ address: quote.address, symbol: quote.symbol || "token", decimals: quote.decimals! }}
          usd={{ base: invert ? p.price1Usd : p.price0Usd, quote: invert ? p.price0Usd : p.price1Usd }}
          tokens={tokens.rows.filter((t) => t.symbol && t.decimals !== null && t.pools > 0).map((t) => ({ address: t.address, symbol: t.symbol as string, priceUsd: t.priceUsd, tvlRefUsd: t.tvlRefUsd }))} />
      ) : <p className="t-empty">Trading is not available for this pool right now.</p>}
      <p className="nx-via">Through the <a href={`/terminal/pools/${p.poolId}`}>{base.symbol || short(base.address)}/{quote.symbol || short(quote.address)} {feeLabel(p.fee)} pool</a> on Uniswap {p.protocol}. Your wallet signs every step.</p>
      <section className="t-section nx-wide">
        <div className="t-section-head"><h2>Most swapped today</h2><a href="/terminal/pools?sort=volume">All pools</a></div>
        <PoolTable rows={top.rows} empty="No swaps in the last 24 hours yet." />
      </section>
    </div>
  );
}
