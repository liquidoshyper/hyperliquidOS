-- Token metadata, current pool state and current USD prices. All derived; safe to rebuild.

CREATE TABLE IF NOT EXISTS tokens (
  chain_id   INTEGER NOT NULL,
  address    TEXT NOT NULL,              -- lowercase; zero address = native HYPE
  symbol     TEXT,                       -- as reported by the contract: untrusted display text
  name       TEXT,
  decimals   INTEGER,                    -- NULL when the contract does not answer
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, address)
);

-- Price, tick and in-range liquidity of each pool as of `updated_block`.
CREATE TABLE IF NOT EXISTS pool_state (
  chain_id       INTEGER NOT NULL,
  pool_id        TEXT NOT NULL,
  sqrt_price_x96 NUMERIC(78,0) NOT NULL,
  tick           INTEGER NOT NULL,
  liquidity      NUMERIC(78,0) NOT NULL,
  updated_block  BIGINT NOT NULL,
  PRIMARY KEY (chain_id, pool_id)
);

-- Current USD price per token. `usd_x36_per_raw` is USD per smallest token unit, times 10^36,
-- so even very cheap 18-decimal tokens keep precision as an integer.
CREATE TABLE IF NOT EXISTS token_prices (
  chain_id        INTEGER NOT NULL,
  token           TEXT NOT NULL,
  usd_x36_per_raw NUMERIC(78,0) NOT NULL,
  source_pool     TEXT,                  -- pool the price was read from; NULL for USDC itself
  updated_block   BIGINT NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, token)
);
