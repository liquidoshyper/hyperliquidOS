-- Token logos as the token contract itself reports them (launchpad tokens expose logo()).
-- Only content-addressed IPFS references are kept, normalised to "<cid>" or "<cid>/<path>".
-- logo_checked_at is NULL until the contract has been asked once.
ALTER TABLE tokens ADD COLUMN IF NOT EXISTS logo TEXT;
ALTER TABLE tokens ADD COLUMN IF NOT EXISTS logo_checked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS tokens_logo_unchecked_idx ON tokens (chain_id) WHERE logo_checked_at IS NULL;
