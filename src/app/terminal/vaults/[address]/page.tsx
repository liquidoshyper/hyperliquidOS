import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { PairName, Tile } from "@/components/terminal/parts";
import { VaultPanel } from "@/components/terminal/VaultPanel";
import { PerfChart } from "@/components/terminal/PerfChart";
import { TokenIcon } from "@/components/terminal/TokenIcon";
import { getPool } from "@/lib/terminal/data";
import { priceAtTick } from "@/lib/terminal/format";
import { EXPLORER, apr, feeLabel, num, short, usd } from "@/lib/terminal/format";
import { getVault } from "@/lib/terminal/vault";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vault · HYLQ Terminal" };

export default async function VaultPage({ params, searchParams }: { params: Promise<{ address: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { address } = await params;
  const sp = await searchParams;
  const owner = ((Array.isArray(sp.owner) ? sp.owner[0] : sp.owner) ?? "").trim().toLowerCase();
  const v = await getVault(address, /^0x[0-9a-f]{40}$/.test(owner) ? owner : undefined);
  if (!v) {
    const wellFormed = /^0x[0-9a-f]{40}$/.test(address.toLowerCase());
    return (
      <>
        <div className="t-headrow"><h1 className="t-h1">No vault at this address</h1></div>
        <p className="t-lead">{wellFormed ? <>The address {short(address)} does not run the HYLQ vault contract. A wallet address is not a vault: the vault gets its own address when it is deployed, shown on the deploy page once the transaction is mined.</> : "That is not a contract address."}</p>
        <div className="rw-cta">
          <a className="t-btn" href="/terminal/vaults/deploy">Deploy a vault</a>
          <a className="t-btn ghost" href="/terminal/vaults">All vaults</a>
        </div>
      </>
    );
  }
  const supply = BigInt(v.totalSupply), mine = v.ownerShares !== null ? BigInt(v.ownerShares) : null;
  const part = mine !== null && supply > 0n ? Number((mine * 1_000_000n) / supply) / 1_000_000 : null;
  const sym = (t: typeof v.token0) => t.symbol ?? short(t.address);
  const tok = (t: typeof v.token0) => ({ address: t.address, symbol: sym(t), decimals: t.decimals ?? 18 });
  // A full-range position tracks the square root of the price move; holding half of each token tracks its average.
  const pool = await getPool(v.poolId).catch(() => null);
  const prices = (pool?.hours ?? []).flatMap((h) => { const px = priceAtTick(h.closeTick, v.token0.decimals, v.token1.decimals); return px !== null && px > 0 && Number.isFinite(px) ? [{ t: h.hour, px }] : []; });
  const perf = prices.map((p) => { const r = p.px / prices[0].px; return { t: p.t, vault: 100 * Math.sqrt(r), hold: 100 * (1 + r) / 2 }; });
  const val = (amount: number | string | null, t: typeof v.token0, usdEach: number | null | undefined) => `${num(amount, 4)} ${sym(t)}${usdEach != null && amount != null ? ` (${usd(Number(amount) * usdEach)})` : ""}`;
  return (
    <>
      <p className="t-crumb"><a href="/terminal/vaults">Vaults</a> / {sym(v.token0)}/{sym(v.token1)}</p>
      <div className="t-headrow"><h1 className="t-h1 nx-vh"><span className="nx-stack"><TokenIcon address={v.token0.address} symbol={v.token0.symbol} size={30} /><TokenIcon address={v.token1.address} symbol={v.token1.symbol} size={30} /></span>{sym(v.token0)}/{sym(v.token1)} vault <span className="t-badge">beta</span></h1><AutoRefresh seconds={20} /></div>
      <div className="t-tiles nx-bar">
        <Tile label="Strategy" value="Full range" note="Fees compounded automatically" />
        <Tile label="TVL" value={usd(v.tvlUsd)} note={`${num(v.amount0, 4)} ${sym(v.token0)} + ${num(v.amount1, 4)} ${sym(v.token1)}`} />
        <Tile label="Pool fee APR" value={apr(v.poolFeeApr)} note={`${100 - v.feeBps / 100}% of fees go to depositors`} />
        <Tile label="Your share" value={part !== null ? `${(part * 100).toLocaleString("en-US", { maximumFractionDigits: 4 })}%` : "–"} note={part !== null && v.tvlUsd !== null ? `About ${usd(v.tvlUsd * part)}` : "Enter a wallet below"} />
      </div>
      <div className="nx-split">
        <div className="nx-main">
          <div className="nx-card nx-chartcard">
            <div className="nx-subhead first"><h2>Performance</h2><span className="t-muted">Before fees, from this pool&apos;s hourly prices, last {perf.length} trading hours</span></div>
            <PerfChart points={perf} names={["Full-range position", `Holding ${sym(v.token0)} and ${sym(v.token1)}`]} />
          </div>
          <h2 className="nx-h2">About</h2>
          <div className="nx-card nx-about">
            <p>One full-range position in the <a href={`/terminal/pools/${v.poolId}`}>{sym(v.token0)}/{sym(v.token1)} {feeLabel(v.fee)} pool</a> on Uniswap v4, shared by everyone who deposits. Trading fees go back into the position, so each share grows without anyone managing it.</p>
            <dl className="vt-facts">
              <div><dt>Holds now</dt><dd>{val(v.amount0, v.token0, pool?.price0Usd)} + {val(v.amount1, v.token1, pool?.price1Usd)}</dd></div>
              <div><dt>Contract</dt><dd><a href={`${EXPLORER}/address/${v.address}`} target="_blank" rel="noreferrer">{short(v.address, 10, 8)}</a></dd></div>
              <div><dt>Code</dt><dd>Matches the HylqVault source in the HYLQ repository</dd></div>
              <div><dt>Share token</dt><dd>{v.name} ({v.symbol})</dd></div>
              <div><dt>Range</dt><dd>Full range (ticks {v.tickLower.toLocaleString("en-US")} to {v.tickUpper.toLocaleString("en-US")})</dd></div>
              <div><dt>Protocol fee, {v.feeBps / 100}% of trading fees, paid to</dt><dd><a href={`${EXPLORER}/address/${v.feeRecipient}`} target="_blank" rel="noreferrer">{short(v.feeRecipient)}</a></dd></div>
              <div><dt>Protocol fee waiting to be paid</dt><dd>{num(v.owed0, 6)} {sym(v.token0)} + {num(v.owed1, 6)} {sym(v.token1)}</dd></div>
            </dl>
            <form className="t-owner" action={`/terminal/vaults/${v.address}`} method="get">
              <label className="sr" htmlFor="owner">Wallet address</label>
              <input id="owner" name="owner" type="text" placeholder="0x… wallet address" defaultValue={owner} maxLength={42} spellCheck={false} autoComplete="off" />
              <button type="submit" className="t-btn ghost">Show my share</button>
            </form>
          </div>
        </div>
        <aside className="nx-aside">
          <VaultPanel vault={v.address} poolId={v.poolId} token0={tok(v.token0)} token1={tok(v.token1)} tickLower={v.tickLower} tickUpper={v.tickUpper} />
        </aside>
      </div>
    </>
  );
}
