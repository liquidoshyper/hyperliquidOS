// HYLQ whitelist schema. Idempotent: runs once per server process on first DB use.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS whitelist_members (
  id          BIGSERIAL PRIMARY KEY,
  spot        INTEGER NOT NULL UNIQUE CHECK (spot BETWEEN 1 AND 1000),
  method      TEXT NOT NULL CHECK (method IN ('email', 'wallet', 'x')),
  identifier  TEXT NOT NULL,          -- normalized email, lowercase 0x address, or X user id
  display     TEXT,                   -- e.g. @handle for X
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (method, identifier)
);

CREATE TABLE IF NOT EXISTS email_confirmations (
  token_hash  TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS email_confirmations_email_idx ON email_confirmations (email, created_at);

CREATE TABLE IF NOT EXISTS wallet_challenges (
  nonce       TEXT PRIMARY KEY,
  address     TEXT NOT NULL,
  message     TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  count        INTEGER NOT NULL
);

-- Token logos, already shrunk, so a logo is fetched from IPFS once and not once per visitor.
CREATE TABLE IF NOT EXISTS token_logo_cache (
  ref        text PRIMARY KEY,
  mime       text NOT NULL,
  bytes      bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Wallets that whitelist members register for the airdrop. The whitelist itself is never changed:
-- each row points at a member. 'registered' is the member's wallet; 'conflict' records a later
-- attempt to register a different wallet for the same member, kept for review.
CREATE TABLE IF NOT EXISTS airdrop_wallets (
  id         BIGSERIAL PRIMARY KEY,
  member_id  BIGINT NOT NULL REFERENCES whitelist_members(id),
  address    TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('registered', 'conflict')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, address)
);
CREATE UNIQUE INDEX IF NOT EXISTS airdrop_wallets_member_idx ON airdrop_wallets (member_id) WHERE status = 'registered';
CREATE UNIQUE INDEX IF NOT EXISTS airdrop_wallets_address_idx ON airdrop_wallets (address) WHERE status = 'registered';

-- Actions people complete through HYLQ itself (not everything on the chain). A row is written only
-- after the server has read the transaction from the chain and seen that it was built by HYLQ.
CREATE TABLE IF NOT EXISTS hylq_activity (
  id         BIGSERIAL PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('swap', 'liquidity', 'vault', 'perps')),
  tx_hash    TEXT NOT NULL UNIQUE,
  wallet     TEXT NOT NULL,
  pool_id    TEXT,
  pair       TEXT,
  usd        DOUBLE PRECISION NOT NULL DEFAULT 0,
  fee_usd    DOUBLE PRECISION NOT NULL DEFAULT 0,
  at         TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hylq_activity_at_idx ON hylq_activity (at);
`;
