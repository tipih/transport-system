-- Adds bearer-token tracking links for existing installations.
CREATE TABLE IF NOT EXISTS delivery_tracking_tokens (
    tracking_id SERIAL PRIMARY KEY,
    delivery_id INT UNIQUE NOT NULL REFERENCES deliveries(delivery_id) ON DELETE CASCADE,
    token_hash CHAR(64) UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS delivery_tracking_tokens_hash_idx
    ON delivery_tracking_tokens (token_hash);