-- HYLQ Terminal indexer schema. Idempotent.
-- Token amounts and other uint256/int256 values are stored as NUMERIC(78,0): raw integers, never floats.
-- Every row carries its block number and hash so a reorg can be rolled back by block number.

CREATE TABLE IF NOT EXISTS indexer_checkpoints (
  chain_id     INTEGER PRIMARY KEY,
  block_number BIGINT NOT NULL,
  block_hash   TEXT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Hashes of blocks the indexer has passed, used to find the common ancestor after a reorg.
CREATE TABLE IF NOT EXISTS indexed_blocks (
  chain_id     INTEGER NOT NULL,
  block_number BIGINT NOT NULL,
  block_hash   TEXT NOT NULL,
  block_time   TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (chain_id, block_number)
);

CREATE TABLE IF NOT EXISTS pools (
  chain_id       INTEGER NOT NULL,
  pool_id        TEXT NOT NULL,            -- Uniswap v4 PoolId (bytes32, lowercase hex)
  currency0      TEXT NOT NULL,            -- lowercase address; zero address = native HYPE
  currency1      TEXT NOT NULL,
  fee            INTEGER NOT NULL,         -- 0x800000 flag = dynamic fee set by the hook
  tick_spacing   INTEGER NOT NULL,
  hooks          TEXT NOT NULL,            -- zero address = no hook
  init_sqrt_price_x96 NUMERIC(78,0) NOT NULL,
  init_tick      INTEGER NOT NULL,
  created_block  BIGINT NOT NULL,
  created_block_hash TEXT NOT NULL,
  created_tx     TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (chain_id, pool_id)
);
CREATE INDEX IF NOT EXISTS pools_currency0_idx ON pools (chain_id, currency0);
CREATE INDEX IF NOT EXISTS pools_currency1_idx ON pools (chain_id, currency1);
CREATE INDEX IF NOT EXISTS pools_created_block_idx ON pools (chain_id, created_block);

CREATE TABLE IF NOT EXISTS pool_events (
  chain_id        INTEGER NOT NULL,
  block_number    BIGINT NOT NULL,
  log_index       INTEGER NOT NULL,
  block_hash      TEXT NOT NULL,
  block_time      TIMESTAMPTZ NOT NULL,
  tx_hash         TEXT NOT NULL,
  pool_id         TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('swap', 'modify_liquidity', 'donate')),
  sender          TEXT NOT NULL,
  amount0         NUMERIC(78,0),           -- swap (signed), donate
  amount1         NUMERIC(78,0),
  sqrt_price_x96  NUMERIC(78,0),           -- swap: price after the swap
  liquidity       NUMERIC(78,0),           -- swap: active liquidity after the swap
  tick            INTEGER,                 -- swap: tick after the swap
  fee             INTEGER,                 -- swap: LP fee actually charged, in hundredths of a bip
  tick_lower      INTEGER,                 -- modify_liquidity
  tick_upper      INTEGER,
  liquidity_delta NUMERIC(78,0),           -- modify_liquidity (signed)
  salt            TEXT,
  PRIMARY KEY (chain_id, block_number, log_index)
);
CREATE INDEX IF NOT EXISTS pool_events_pool_idx ON pool_events (chain_id, pool_id, block_number, log_index);
CREATE INDEX IF NOT EXISTS pool_events_time_idx ON pool_events (chain_id, block_time);
