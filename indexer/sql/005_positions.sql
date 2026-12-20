-- Who holds each Uniswap v4 PositionManager NFT. The liquidity itself is in pool_events,
-- where the PositionManager is the sender and `salt` is the token id as bytes32.

CREATE TABLE IF NOT EXISTS positions (
  chain_id      INTEGER NOT NULL,
  token_id      NUMERIC(78,0) NOT NULL,
  owner         TEXT NOT NULL,            -- lowercase; zero address = burned
  minted_block  BIGINT NOT NULL,
  updated_block BIGINT NOT NULL,
  PRIMARY KEY (chain_id, token_id)
);
CREATE INDEX IF NOT EXISTS positions_owner_idx ON positions (chain_id, owner);
CREATE INDEX IF NOT EXISTS pool_events_salt_idx ON pool_events (chain_id, salt, sender) WHERE kind = 'modify_liquidity';
