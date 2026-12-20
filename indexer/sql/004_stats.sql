-- Per-pool and per-token figures the Terminal lists and ranks by. All derived; safe to rebuild.

-- How far each derived table has been brought up to date.
CREATE TABLE IF NOT EXISTS derived_progress (
  chain_id     INTEGER NOT NULL,
  name         TEXT NOT NULL,
  block_number BIGINT NOT NULL,
  PRIMARY KEY (chain_id, name)
);

CREATE TABLE IF NOT EXISTS pool_stats (
  chain_id       INTEGER NOT NULL,
  pool_id        TEXT NOT NULL,
  tvl0           NUMERIC(78,0) NOT NULL,   -- raw token units backing all open liquidity
  tvl1           NUMERIC(78,0) NOT NULL,
  -- Value of the reference side only (USDC, HYPE, WHYPE). A token that is priced only by its own
  -- pool can show any "value" it likes, so lists are ranked by this column, not by tvl_usd.
  tvl_ref_usd    NUMERIC NOT NULL DEFAULT 0,
  tvl_usd        NUMERIC,                  -- both sides at current prices; NULL when a side has no price
  volume_usd_24h NUMERIC NOT NULL DEFAULT 0,
  fees_usd_24h   NUMERIC NOT NULL DEFAULT 0,
  swaps_24h      INTEGER NOT NULL DEFAULT 0,
  updated_block  BIGINT NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, pool_id)
);
CREATE INDEX IF NOT EXISTS pool_stats_tvl_idx ON pool_stats (chain_id, tvl_ref_usd DESC);
CREATE INDEX IF NOT EXISTS pool_stats_volume_idx ON pool_stats (chain_id, volume_usd_24h DESC);

CREATE TABLE IF NOT EXISTS token_stats (
  chain_id       INTEGER NOT NULL,
  token          TEXT NOT NULL,
  pools          INTEGER NOT NULL,
  tvl_ref_usd    NUMERIC NOT NULL,         -- reference-side value of the pools this token trades in
  volume_usd_24h NUMERIC NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, token)
);
CREATE INDEX IF NOT EXISTS token_stats_tvl_idx ON token_stats (chain_id, tvl_ref_usd DESC);
CREATE INDEX IF NOT EXISTS token_stats_volume_idx ON token_stats (chain_id, volume_usd_24h DESC);

CREATE INDEX IF NOT EXISTS tokens_symbol_idx ON tokens (chain_id, lower(symbol) text_pattern_ops);
