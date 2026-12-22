import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { ConnectWallet } from "@/components/terminal/ConnectWallet";
import { PairName, Tile } from "@/components/terminal/parts";
import { VaultPanel } from "@/components/terminal/VaultPanel";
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
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1"><PairName pool={v} /> vault <span className="t-badge">beta</span></h1><AutoRefresh seconds={20} /></div>
      <p className="t-lead">One full-range position in the <a href={`/terminal/pools/${v.poolId}`}>{sym(v.token0)}/{sym(v.token1)} {feeLabel(v.fee)} pool</a> on Uniswap v4, shared by everyone who deposits. Trading fees go back into the position.</p>
      <div className="t-tiles">
        <Tile label="Vault value" value={usd(v.tvlUsd)} note={`${num(v.amount0, 4)} ${sym(v.token0)} + ${num(v.amount1, 4)} ${sym(v.token1)}`} />
        <Tile label="Pool fee APR" value={apr(v.poolFeeApr)} note="Pool fees over 24 hours, annualised" />
        <Tile label="Fees to depositors" value={`${100 - v.feeBps / 100}%`} note="Compounded into the position" />
        <Tile label="Your share" value={part !== null ? `${(part * 100).toLocaleString("en-US", { maximumFractionDigits: 4 })}%` : "–"} note={part !== null && v.tvlUsd !== null ? `About ${usd(v.tvlUsd * part)}` : "Enter a wallet below"} />
      </div>
      <div className="vt-grid">
        <div className="vt-card">
          <dl className="vt-facts">
            <div><dt>Contract</dt><dd><a href={`${EXPLORER}/address/${v.address}`} target="_blank" rel="noreferrer">{v.address}</a></dd></div>
            <div><dt>Code</dt><dd>Matches the HylqVault source in the HYLQ repository</dd></div>
            <div><dt>Share token</dt><dd>{v.name} ({v.symbol})</dd></div>
            <div><dt>Range</dt><dd>Full range (ticks {v.tickLower.toLocaleString("en-US")} to {v.tickUpper.toLocaleString("en-US")})</dd></div>
            <div><dt>Protocol fee, {v.feeBps / 100}% of trading fees, paid to</dt><dd><a href={`${EXPLORER}/address/${v.feeRecipient}`} target="_blank" rel="noreferrer">{short(v.feeRecipient)}</a></dd></div>
            <div><dt>Protocol fee waiting to be paid</dt><dd>{num(v.owed0, 6)} {sym(v.token0)} + {num(v.owed1, 6)} {sym(v.token1)}</dd></div>
          </dl>
          <form className="t-owner" action={`/terminal/vaults/${v.address}`} method="get">
            <label className="sr" htmlFor="owner">Wallet address</label>
            <input id="owner" name="owner" type="text" placeholder="0x… wallet address" defaultValue={owner} maxLength={42} spellCheck={false} autoComplete="off" />
            <button type="submit" className="t-btn">Show my share</button>
            <ConnectWallet compact />
          </form>
        </div>
        <VaultPanel vault={v.address} poolId={v.poolId} token0={tok(v.token0)} token1={tok(v.token1)} tickLower={v.tickLower} tickUpper={v.tickUpper} />
      </div>
    </>
  );
}
