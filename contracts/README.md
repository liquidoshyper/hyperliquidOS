# HYLQ contracts

**Status: not audited.** The vault factory (`0xef49c91e17b5590513131f27cb130ef42c5ed7fc`) and the first vault (`0xe9443e41655c795644467415a8f22437858d9ec9`, HYPE/USDC 0.3%) are deployed on Elysium mainnet and used by the Vaults pages of the website. The sections below describe the first vault contract; the factory and `HylqVaultV2` add hook pools and a fee share set at creation.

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

## Platform share and deployment

- The constructor takes `feeBps` (hundredths of a percent, at most 2000 = 20%). That share of the **trading fees** the position earns is set aside in `owed0`/`owed1` each time fees are collected; deposits are never charged. `claimPlatformFees()` (callable by anyone) pays it to `feeRecipient`, which is the address that deployed the vault. Rate and recipient are immutable.
- `node build.mjs` also writes `../src/lib/terminal/vault-artifact.json` (ABI, creation code, runtime code and the positions of the immutable slots). The Terminal deploys from it at `/terminal/vaults/deploy` using the visitor's wallet, and `/terminal/vaults/<address>` only opens an address whose runtime code equals this build with the immutable slots blanked and whose PositionManager and StateView are Uniswap's.
- Once a vault is deployed from a given artifact, do not regenerate the artifact from changed source: the deployed vault would stop passing that check. Add listed vault addresses to `src/lib/terminal/vaults.json`.

## Factory: one vault for any pool

`src/HylqVaultFactory.sol` is deployed once with the platform share (basis points, at most 2000) and its
recipient. After that anyone can call `createVault(poolKey)` for an initialised Uniswap v4 pool, with or
without a hook. Each pool gets exactly one vault (`vaultOf(poolId)`, `allVaults`), created with CREATE2 from
`src/HylqVaultV2.sol`, which is the first vault plus hook support and a recipient passed in by the factory.
The factory has no owner and nothing in it can be changed after deployment.

`test/factory.sim.ts` runs the factory and two of its vaults in one simulated block: the hook-free HYPE/USDC
pool and the HYPE/HYLQ launchpad pool (dynamic fee, with a hook). Pools whose hook takes or adds tokens when
liquidity changes are outside what the test covers.

The Terminal reads the factory address from `VAULT_FACTORY` in `src/lib/terminal/platform.ts`. While it is
empty, `/terminal/vaults/factory` offers the deployment from a wallet.
