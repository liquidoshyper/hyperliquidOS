import { AutoRefresh } from "@/components/terminal/AutoRefresh";
import { PairName } from "@/components/terminal/parts";
import { TokenIcon } from "@/components/terminal/TokenIcon";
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
  const sym = (t: { symbol: string | null; address: string }) => t.symbol ?? short(t.address);
  const byValue = [...vaults].sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0) || (b.poolFeeApr ?? 0) - (a.poolFeeApr ?? 0));
  const byApr = [...vaults].sort((a, b) => (b.poolFeeApr ?? -1) - (a.poolFeeApr ?? -1)).slice(0, 4);
  const top = byValue[0];
  const stack = (v: (typeof vaults)[number], size = 22) => <span className="nx-stack"><TokenIcon address={v.token0.address} symbol={v.token0.symbol} size={size} /><TokenIcon address={v.token1.address} symbol={v.token1.symbol} size={size} /></span>;
  return (
    <>
      <div className="vx-top">
        {top ? (
          <div className="nx-card vx-feature">
            {stack(top, 40)}
            <h1>{sym(top.token0)}/{sym(top.token1)} vault</h1>
            <p>Full-range Uniswap v4 position that puts its trading fees back in. No owner, open to everyone.</p>
            <dl>
              <div><dt>Strategy</dt><dd>Full range</dd></div>
              <div><dt>TVL</dt><dd>{usd(top.tvlUsd)}</dd></div>
              <div><dt>Exposure</dt><dd>{stack(top)}</dd></div>
              <div><dt>Pool fee APR</dt><dd className="pf-aprv">{apr(top.poolFeeApr)}</dd></div>
            </dl>
            <a className="t-btn" href={`/terminal/vaults/${top.address}`}>Supply {sym(top.token0)} or {sym(top.token1)}</a>
          </div>
        ) : <div className="nx-card vx-feature"><h1>Vaults</h1><p>No vault is listed yet.</p></div>}
        <div className="vx-side">
          <div className="nx-card vx-intro"><div><h2>Vaults <span className="t-badge">beta</span></h2><AutoRefresh seconds={30} /></div><p>{vaults.length.toLocaleString("en-US")} {vaults.length === 1 ? "vault" : "vaults"} holding {usd(tvl)}. Deposit once and the vault compounds for you.</p></div>
          <div className="nx-card vx-topl">
            <div className="vx-topl-head"><span>Top vaults</span><span>Pool fee APR</span></div>
            {byApr.map((v) => <a key={v.address} href={`/terminal/vaults/${v.address}`}>{stack(v, 18)}<b>{sym(v.token0)}/{sym(v.token1)}</b><em>{apr(v.poolFeeApr)}</em></a>)}
            {byApr.length === 0 && <p>No vault yet.</p>}
          </div>
        </div>
      </div>
      <section className="t-section vt-list">
        <div className="t-section-head"><h2 className="nx-explore">Explore</h2>{factory ? <a href="/terminal/pools?protocol=v4">Create one from any v4 pool</a> : <a href="/terminal/vaults/deploy">Deploy a vault</a>}</div>
        <div className="t-table-wrap">
          <table className="t-table ranked">
            <thead><tr><th>Vault</th><th>Strategy</th><th className="r">TVL</th><th>Exposure</th><th className="r">Fees to depositors</th><th className="r">Pool fee APR</th></tr></thead>
            <tbody>
              {byValue.map((v, i) => (
                <tr key={v.address} style={{ ["--i" as string]: i }}>
                  <td><a className="t-rowlink" href={`/terminal/vaults/${v.address}`}><PairName pool={v} /></a></td>
                  <td>Full range</td>
                  <td className="r">{usd(v.tvlUsd)}</td>
                  <td>{stack(v)}</td>
                  <td className="r">{100 - v.feeBps / 100}%</td>
                  <td className="r"><span className="pf-aprv">{apr(v.poolFeeApr)}</span></td>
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
          <button type="submit" className="t-btn ghost">Open vault</button>
        </form>
      </section>
    </>
  );
}
