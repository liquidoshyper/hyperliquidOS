# HYLQ contracts

**Status: written and tested by simulation only. Not audited. Not deployed anywhere.**
Nothing in this folder is used by the website or the indexer.

## HylqVault

A vault for one Uniswap v4 pool (pools with hooks are refused):

- holds a single full-range position owned by the vault;
- `deposit` adds liquidity and mints shares in proportion to the liquidity added;
- `withdraw` burns shares and pays that share of the position plus any idle balance;
- `compound` (anyone may call) collects the position's fees and adds them back as liquidity.

There is no owner, no manager, no fee and no upgrade path. The first deposit locks 1,000 shares for good.

Known limits, to be looked at in a review before any deployment:

- fee-on-transfer and rebasing tokens are not supported;
- compounding uses the pool's spot price, so a price pushed inside the same transaction can skew how much of the idle fees goes in (bounded by the idle fees);
- deposits and withdrawals rely on the caller's own amount limits for slippage protection.

## Build and test

```
npm install
RPC_URL=<Elysium RPC> npm test
```

`npm test` compiles with the bundled solc 0.8.26 and runs `test/vault.sim.ts`, which simulates the whole life cycle
(deploy, two deposits, trades that leave fees, compound, two withdrawals, and the calls that must revert) against the
live HYPE/USDC 0.3% pool inside one `eth_simulateV1` block. No transaction is sent.
