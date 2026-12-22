import { PairName } from "@/components/terminal/parts";
import { VaultDeploy } from "@/components/terminal/VaultDeploy";
import { CreateVault } from "@/components/terminal/VaultFactory";
import { vaultFactory } from "@/lib/terminal/platform";
import { factoryVaultOf } from "@/lib/terminal/vault";
import { getPool } from "@/lib/terminal/data";
import { ZERO_ADDRESS, feeLabel, short, usd } from "@/lib/terminal/format";
import { DEFAULT_VAULT_POOL } from "@/lib/terminal/vault-shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Deploy a vault · HYLQ Terminal" };

export default async function DeployVaultPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = ((Array.isArray(sp.pool) ? sp.pool[0] : sp.pool) ?? DEFAULT_VAULT_POOL).trim().toLowerCase();
  const p = await getPool(id);
  const factory = vaultFactory();
  const ok = p !== null && p.protocol === "v4" && (factory !== null || p.hooks === ZERO_ADDRESS);
  const made = ok && factory && p ? await factoryVaultOf(p.poolId) : null;
  const sym = (t: { symbol: string | null; address: string }) => t.symbol ?? short(t.address);
  return (
    <>
      <div className="t-headrow"><h1 className="t-h1">Deploy a vault</h1></div>
      <p className="t-lead">A vault is its own contract for one pool. The wallet that deploys it pays the gas and becomes the address the platform share is paid to. Once deployed, the contract cannot be changed or removed.</p>
      <form className="t-owner" action="/terminal/vaults/deploy" method="get">
        <label className="sr" htmlFor="pool">Pool id</label>
        <input id="pool" name="pool" type="text" placeholder="0x… Uniswap v4 pool id" defaultValue={id} maxLength={66} spellCheck={false} autoComplete="off" />
        <button type="submit" className="t-btn ghost">Use this pool</button>
      </form>
      {!ok && <p className="t-lead">{p === null ? "That pool id is not known to the Terminal." : factory ? "Vaults support Uniswap v4 pools. Pick another pool." : "Vaults support Uniswap v4 pools without a hook. Pick another pool."}</p>}
      {ok && p && (
        <div className="vt-grid">
          <div className="vt-card">
            <dl className="vt-facts">
              <div><dt>Pool</dt><dd><a href={`/terminal/pools/${p.poolId}`}><PairName pool={p} /></a> {feeLabel(p.fee)}</dd></div>
              <div><dt>Pool TVL</dt><dd>{usd(p.tvlUsd)}</dd></div>
              <div><dt>Position</dt><dd>One full-range position owned by the vault</dd></div>
            </dl>
            <ol className="vt-steps">
              <li><b>Connect</b> the wallet that should receive the platform share, on Elysium, with a little HYPE for gas.</li>
              <li><b>Choose</b> the platform share and press Deploy. The page dry-runs the deployment first.</li>
              <li><b>Confirm</b> one transaction in the wallet. The vault address appears here when it is mined.</li>
              <li><b>Open</b> the vault and make a first small deposit to start its position.</li>
            </ol>
          </div>
          {factory
            ? <div className="vt-card"><p className="t-lead">{made ? "This pool already has its vault." : "The factory creates this pool's vault in one transaction. Anyone can press it."}</p>
                {made ? <a className="t-btn" href={`/terminal/vaults/${made}`}>Open vault</a> : <CreateVault factory={factory} poolId={p.poolId} poolKey={{ currency0: p.token0.address as `0x${string}`, currency1: p.token1.address as `0x${string}`, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks as `0x${string}` }} />}</div>
            : <VaultDeploy pair={`${sym(p.token0)}/${sym(p.token1)}`} poolKey={{ currency0: p.token0.address as `0x${string}`, currency1: p.token1.address as `0x${string}`, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks as `0x${string}` }} />}
        </div>
      )}
    </>
  );
}
