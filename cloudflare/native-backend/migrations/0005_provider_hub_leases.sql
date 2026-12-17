-- One fenced lease for the stable BIQUOTE INDICATIVE Durable Object identity.
-- Existing active_quote_hubs is retained for rollback/legacy inspection only.
CREATE TABLE IF NOT EXISTS provider_hub_leases (
  hub_key TEXT PRIMARY KEY NOT NULL,
  lease_token TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
