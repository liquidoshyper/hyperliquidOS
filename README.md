# HYLQ LiquidityOS

The liquidity engine of Elysium. One app at [hylq.fi](https://hylq.fi) to find any Uniswap v4 or v3 pool on Elysium (chain ID 99901, gas token HYPE), trade it, provide liquidity, and put it in a vault. Every action is a transaction the visitor signs from their own wallet. HYLQ never holds funds.

## What is in this repository

| Folder | What it is |
| --- | --- |
| `src/` | The web app (Next.js): landing page, Terminal, and the open API |
| `indexer/` | The indexer that reads Uniswap v4 and v3 events on Elysium into Postgres. Read-only. See [indexer/README.md](indexer/README.md) |
| `contracts/` | Vault and vault factory contracts with their simulation tests. See [contracts/README.md](contracts/README.md) |

## Modules

| Module | Page | What it does |
| --- | --- | --- |
| Terminal | `/terminal`, `/terminal/pools`, `/terminal/tokens` | Markets, pools and tokens for the whole chain, ranked by size, volume, trend and age |
| Swap | every pool page | Buy and sell through Uniswap's Universal Router on v4, v3 and hook pools |
| Liquidity | pool pages, `/terminal/positions` | Add, increase, remove, collect fees and rebalance on v4 and v3 positions |
| Portfolio | `/terminal/positions` | Wallet balances, positions, 7-day value chart, fee APR per pool |
| Vaults | `/terminal/vaults` | Full-range, auto-compounding vaults; a factory creates one for any v4 pool |
| Optimizer | `/terminal/optimizer` | Compares price ranges on the last week of pool data |
| Intelligence | `/terminal/intelligence` | Rule-based signals: volume spikes, volume drops, large price moves |
| Rewards | `/terminal/rewards` | Points for in-range liquidity |
| Open API | `/terminal/api` | Read-only JSON API, OpenAPI document, MCP endpoint, `llms.txt` |
| Precompiles Lab | `/terminal/lab` | Elysium **testnet** (chain ID 99801): live explorer of the EL1Read precompile reads and an EL1Write order dry run |

## Contracts on Elysium mainnet

| Contract | Address |
| --- | --- |
| Vault factory | `0xef49c91e17b5590513131f27cb130ef42c5ed7fc` |
| HYPE/USDC 0.3% vault | `0xe9443e41655c795644467415a8f22437858d9ec9` |

The vault contracts have not been audited.

## Elysium precompiles

The Lab page reads HyperCore data from Elysium testnet through EL1Read by plain `eth_call`: the catalogue of reads is in `src/lib/terminal/precompiles.ts` and the runner in `src/lib/terminal/precompile-run.ts`. The interfaces come from Kinetiq's [elysium-lib](https://github.com/kinetiq-research/elysium-lib). Nothing on mainnet uses a precompile yet.

## Run the web app

```sh
npm install
cp .env.example .env.local   # fill in the values
npm run dev
```

The app needs a Postgres database filled by the indexer (`DATABASE_URL`), a `SESSION_SECRET` and the public `SITE_URL`. The Elysium RPC endpoint defaults to the public one; set `ELYSIUM_RPC_URL` (and `ELYSIUM_RPC_AUTHORIZATION` if the provider needs a header) to use another. Keep keys out of the repository.

```sh
npm run typecheck
npm run build
```

## Run the indexer

```sh
cd indexer
cp .env.example .env   # fill in the values
npm install
npm run migrate
npm start
```

## Hosting

The web app and the indexer run on Railway and deploy from `main`. The database is Postgres on Neon.

## Whitelist

The first version of hylq.fi was a whitelist capped at 1,000 entries. It is closed and full. The code that enforced the cap and the admin export (`GET /api/admin/export`) is still in `src/`.
