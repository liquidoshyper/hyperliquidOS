# HYLQ indexer

Reads Uniswap v4 PoolManager events on Elysium (chain 99901) into Postgres. It is the data
source for the HYLQ Terminal. It is read-only: it never sends transactions.

## What it stores

| Table | Content |
| --- | --- |
| `pools` | One row per `Initialize` event: PoolId, both currencies, fee, tick spacing, hook |
| `pool_events` | `Swap`, `ModifyLiquidity` and `Donate` events, raw integer amounts |
| `indexed_blocks` | Hashes of blocks already passed, used to detect reorgs |
| `indexer_checkpoints` | Last block fully indexed |
| `pool_hourly` | Per pool and hour: swap count, volume, estimated LP fees, closing price. Rebuilt from `pool_events` |

Amounts are `NUMERIC(78,0)` raw integers. Nothing is stored as a float.

## How it works

`syncStep` (in `src/sync.ts`) does one unit of work, and `src/main.ts` calls it in a loop:

1. Check that the checkpoint block's hash still matches the chain. If not, find the newest
   remembered block that still matches, delete everything above it, and continue from there.
2. Read one range of logs (`LOG_RANGE` blocks), decode them, and write rows plus the new
   checkpoint in a single transaction. Writes are safe to repeat.

The same loop backfills history and follows new blocks.

## Run

```sh
cp .env.example .env   # fill in values, then export them
npm install
npm run verify-chain   # live checks of chain id and Uniswap v4 addresses
npm run migrate        # create tables (also runs on start)
npm start
npm run check-pools # compare computed price and in-range liquidity with StateView at the checkpoint
npm test
```

## Metrics

- `src/math/tick.ts` ports Uniswap's TickMath and liquidity-amount formulas with exact integers.
- `src/liquidity.ts` folds `ModifyLiquidity` events into a tick map and derives in-range liquidity,
  the token amounts backing a pool (its TVL in raw token units) and depth for a given price move.
- `src/metrics.ts` rebuilds `pool_hourly` and loads a pool's tick map and latest price.

Fees are estimates: input amount times the fee recorded on each swap. Fees that a hook takes
outside the PoolManager do not appear in these events.

The indexer is a long-running process, so it needs an always-on host. It cannot run on Netlify.

## Not built yet

Prices in USD (so TVL, volume and fees are still in raw token units), the API, and the Terminal pages.
