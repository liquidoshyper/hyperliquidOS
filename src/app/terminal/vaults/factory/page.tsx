import { FactoryDeploy } from "@/components/terminal/VaultFactory";
import { EXPLORER } from "@/lib/terminal/format";
import { FEE_RECIPIENT, VAULT_FEE_BIPS, vaultFactory } from "@/lib/terminal/platform";

export const metadata = { title: "Vault factory · HYLQ Terminal" };

export default function VaultFactoryPage() {
  const factory = vaultFactory();
  return (
    <>
      <p className="t-crumb"><a href="/terminal/vaults">Vaults</a> / Factory</p>
      <div className="t-headrow"><h1 className="t-h1">Vault factory</h1></div>
      <p className="t-lead">One contract that creates the vault of any Uniswap v4 pool. It is deployed once. After that, every pool page offers &ldquo;Create vault&rdquo;, and each pool gets exactly one vault with the same platform share and the same recipient.</p>
      {factory
        ? <div className="vt-card"><dl className="vt-facts">
            <div><dt>Factory</dt><dd><a href={`${EXPLORER}/address/${factory}`} target="_blank" rel="noreferrer">{factory}</a></dd></div>
            <div><dt>Platform share</dt><dd>{VAULT_FEE_BIPS / 100}% of trading fees</dd></div>
            <div><dt>Create a vault</dt><dd>Open any <a href="/terminal/pools?protocol=v4">Uniswap v4 pool</a> and press Create vault</dd></div>
          </dl></div>
        : /^0x[0-9a-fA-F]{40}$/.test(FEE_RECIPIENT)
          ? <FactoryDeploy recipient={FEE_RECIPIENT as `0x${string}`} feeBps={VAULT_FEE_BIPS} />
          : <p className="t-lead">No recipient is set for the platform share yet.</p>}
    </>
  );
}
