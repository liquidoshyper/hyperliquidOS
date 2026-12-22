import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { PairName, Tile } from "@/components/terminal/parts";
import { apr, short, usd } from "@/lib/terminal/format";
import { redirect } from "next/navigation";
import { vaultFactory } from "@/lib/terminal/platform";
import { listVaults } from "@/lib/terminal/vault";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vaults · HYLQ Terminal" };

export default async function VaultsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const typed = ((Array.isArray(sp.vault) ? sp.vault[0] : sp.vault) ?? "").trim().toLowerCase();
  if (/^0x[0-9a-f]{40}$/.test(typed)) redirect(`/terminal/vaults/${typed}`);
  const vaults = await listVaults();
  const factory = vaultFactory();
  const tvl = vaults.reduce((s, v) => s + (v.tvlUsd ?? 0), 0);
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Vaults <span className="t-badge">beta</span></h1><AutoRefresh seconds={30} /></div>
      <p className="t-lead">Deposit two tokens once and hold a share of one full-range Uniswap v4 position. The vault puts the trading fees it earns back into the position, so each share grows without anyone managing it. No owner, no upgrade path: deposits, withdrawals and compounding are open to everyone at all times.</p>
      <div className="t-tiles">
        <Tile label="Vaults" value={vaults.length.toLocaleString("en-US")} note={factory ? "Any v4 pool can have one" : "Listed here"} />
        <Tile label="Total value" value={usd(tvl)} note="At on-chain prices" />
        <Tile label="Range" value="Full" note="Always earning, never out of range" />
        <Tile label="Compounding" value="Automatic" note="On every deposit and withdrawal" />
      </div>
      <section className="t-section vt-list">
        <div className="t-section-head"><h2>All vaults</h2>{factory ? <a href="/terminal/pools?protocol=v4">Create one from any v4 pool</a> : <a href="/terminal/vaults/deploy">Deploy a vault</a>}</div>
        <div className="t-table-wrap">
          <table className="t-table ranked">
            <thead><tr><th>Vault</th><th className="r">Value</th><th className="r">Pool fee APR</th><th className="r">Fees to depositors</th><th>Contract</th><th /></tr></thead>
            <tbody>
              {vaults.map((v, i) => (
                <tr key={v.address} style={{ ["--i" as string]: i }}>
                  <td><a className="t-rowlink" href={`/terminal/vaults/${v.address}`}><PairName pool={v} /></a></td>
                  <td className="r">{usd(v.tvlUsd)}</td>
                  <td className="r">{apr(v.poolFeeApr)}</td>
                  <td className="r">{100 - v.feeBps / 100}%</td>
                  <td>{short(v.address)}</td>
                  <td className="r"><a className="t-btn" href={`/terminal/vaults/${v.address}`}>Open</a></td>
                </tr>
              ))}
              {vaults.length === 0 && <tr><td colSpan={6}>No vault is listed yet. Deploy the first one, then open it by its address below.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section className="t-section">
        <div className="t-section-head"><h2>Open a vault by address</h2></div>
        <form className="t-owner" action="/terminal/vaults" method="get">
          <label className="sr" htmlFor="vault">Vault contract address</label>
          <input id="vault" name="vault" type="text" placeholder="0x… vault address" defaultValue={typed} maxLength={42} spellCheck={false} autoComplete="off" />
          <button type="submit" className="t-btn">Open vault</button>
        </form>
      </section>
    </>
  );
}
