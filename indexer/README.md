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
| `tokens` | Symbol, name and decimals of every pool currency, read from the contracts |
| `pool_state` | Current price, tick and in-range liquidity of each pool |
| `token_prices` | Current USD price per token and the pool it was read from |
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
npm run check-pools # compare pool_state and tick maps with StateView at the checkpoint
npm run price-live -- <token address>   # price a token straight from the chain, no database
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

## Deploy

Any host that runs a Node 20+ process works. Point the service at this `indexer/` folder as its
root directory, with `npm install` as the build step and `npm start` as the start command, and
set `RPC_URL`, `RPC_AUTHORIZATION`, `DATABASE_URL`, `START_BLOCK` and `LOG_RANGE` as variables.
It listens on no port. With Neon, use the direct connection string (the host without `-pooler`).

## USD prices

No oracle is confirmed live on Elysium, so prices come from the pools themselves (`src/pricing.ts`):

1. USDC is taken as exactly 1 USD.
2. HYPE (native and WHYPE) is priced from the deepest hook-free HYPE/USDC pool.
3. Any other token is priced through its deepest pool against USDC or HYPE (one hop).

Depth is the USD value of the reference side of a pool's in-range liquidity. Pools under 1,000 USD
are ignored, and a token with no qualifying pool gets no price. Prices are integers: USD per
smallest token unit times 10^36.

## Sizing

On Alchemy's pay-as-you-go plan `LOG_RANGE=2000` backfills about 2,700 blocks per second.
A test range of 268,000 blocks produced 7,582 pools and 82,657 events in a 71 MB database, so the
full history (about 16 million events by sampling) needs a database in the 10 GB range.

## Not built yet

USD values in the hourly aggregates, the API, and the Terminal pages.

## Pool and token statistics

`sql/004_stats.sql` adds `pool_stats` and `token_stats`, the tables the Terminal lists and ranks by.
They are only kept once the indexer has caught up with the chain.

- `tvl0`, `tvl1`: token amounts backing all open liquidity, from the tick map at the current price.
- `tvl_ref_usd`: value of the reference side only (USDC, HYPE, WHYPE). Lists are ranked by this,
  because a token priced only by its own pool can show any value it likes in `tvl_usd`.
- `volume_usd_24h`, `fees_usd_24h`, `swaps_24h`: the last 24 hours before the newest indexed block,
  valued at current prices. Fees a hook takes outside the PoolManager are not visible.
- `npm run rebuild-stats` recomputes both tables for every pool.

## Uniswap v3

v3 pools are indexed alongside v4 into the same tables (`pools.protocol = 'v3'`, pool id = the pool contract's address,
swap amounts sign-flipped to v4's convention). The main loop reads the factory's `PoolCreated` logs and every log with a
v3 pool event signature, and keeps only those from pools the factory created. On a database that was already part-way
through history when v3 support arrived, a one-off catch-up (`v3_target`, `v3_pools`, `v3_events` in `derived_progress`)
fills in the blocks behind the checkpoint. `npm run check-v3` compares every v3 pool with its contract on chain.
