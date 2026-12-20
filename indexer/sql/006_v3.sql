-- Uniswap v3 pools share the pool tables. For v3 the pool id is the pool contract's address,
-- hooks is the zero address, and a starting price of 0 means "created but not initialised yet".
ALTER TABLE pools ADD COLUMN IF NOT EXISTS protocol TEXT NOT NULL DEFAULT 'v4';
CREATE INDEX IF NOT EXISTS pools_protocol_idx ON pools (chain_id, protocol) WHERE protocol <> 'v4';
