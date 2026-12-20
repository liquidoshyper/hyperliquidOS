export const metadata = { title: "HYLQ Terminal — Methodology" };

export default function MethodologyPage() {
  return (
    <article className="t-prose">
      <h1 className="t-h1">Methodology</h1>
      <p className="t-lead">How every number in the Terminal is produced, and what it leaves out.</p>
      <h2>Source</h2>
      <p>HYLQ runs its own indexer. It reads the Initialize, Swap, ModifyLiquidity and Donate events of the Uniswap v4 PoolManager on Elysium (chain 99901), starting from the block the contract was deployed in. Nothing comes from a third-party analytics provider. Other exchanges on Elysium are not covered yet.</p>
      <h2>Freshness</h2>
      <p>The bar at the top shows the last block indexed and how old it is. Elysium can reorganise recent blocks; when that happens the indexer rolls back to the last block it still shares with the chain and reads again, so the newest minutes can change.</p>
      <h2>Prices</h2>
      <p>USDC counts as 1 USD. HYPE is priced from the deepest HYPE/USDC pool that has no hook. Every other token is priced through its deepest pool against USDC or HYPE, and only when that pool holds at least 1,000 USD of depth. Tokens without such a pool show no price.</p>
      <h2>TVL</h2>
      <p>For each pool the indexer rebuilds all open liquidity ranges from events and works out the token amounts they hold at the current price. Uncollected fees are not included.</p>
      <p><strong>TVL, reference side</strong> counts only the USDC, HYPE and WHYPE in a pool. Lists are ranked by it. A token that is priced only by its own pool can show any dollar value its creator likes, so counting that side would let a new token rank above real liquidity. The pool page also shows both sides at current prices, labelled as such.</p>
      <h2>Volume and fees</h2>
      <p>Volume is the sum of swap amounts over the 24 hours before the newest indexed block, taken on the reference side when the pool has one and valued at the current price, not the price at the time of each swap. Fees are the input amount times the LP fee recorded on each swap.</p>
      <h2>Hooks</h2>
      <p>A Uniswap v4 pool can run a hook contract that changes fees or takes amounts outside the pool&apos;s own accounting. Those amounts do not appear in pool events, so fees can be understated for pools marked with a hook. HYLQ has not reviewed any hook.</p>
      <h2>Token names</h2>
      <p>Symbols and names are whatever the token contract reports. Anyone can deploy a token called USDC. The three reference tokens carry a ref badge; every other token shows part of its address. Check the address before you trade.</p>
      <h2>Not advice</h2>
      <p>The Terminal reports what is on the chain. It is not investment advice, and a pool appearing here is not an endorsement.</p>
    </article>
  );
}
