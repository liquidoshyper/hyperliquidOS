-- Hourly aggregates per pool, derived from pool_events. Recomputed from the raw events,
-- so it can always be rebuilt. Amounts are raw token units.

CREATE TABLE IF NOT EXISTS pool_hourly (
  chain_id   INTEGER NOT NULL,
  pool_id    TEXT NOT NULL,
  hour       TIMESTAMPTZ NOT NULL,
  swaps      INTEGER NOT NULL,
  volume0    NUMERIC(78,0) NOT NULL,   -- sum of |amount0| over swaps
  volume1    NUMERIC(78,0) NOT NULL,
  -- LP fees, estimated as input amount x the fee recorded on each swap (hundredths of a bip).
  -- Fees a hook takes outside the PoolManager are not visible here.
  fees0      NUMERIC(78,0) NOT NULL,
  fees1      NUMERIC(78,0) NOT NULL,
  close_sqrt_price_x96 NUMERIC(78,0) NOT NULL,
  close_tick INTEGER NOT NULL,
  PRIMARY KEY (chain_id, pool_id, hour)
);
CREATE INDEX IF NOT EXISTS pool_hourly_hour_idx ON pool_hourly (chain_id, hour);
