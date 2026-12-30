-- Binance Spot is a public read-only market-data catalogue. The per-account
-- feed switch remains enforced separately by account_market_feed_controls.
INSERT INTO instrument_entitlements(subject_id,canonical_id,status,granted_at_ms,revoked_at_ms)
SELECT '__public__', m.canonical_id, 'active', m.created_at_ms, NULL
FROM spot_provider_mappings m
JOIN instruments i ON i.canonical_id=m.canonical_id
WHERE m.provider='binance_spot'
  AND m.dataset='SPOT'
  AND m.market_type='spot'
  AND m.valid_to_ns IS NULL
  AND i.is_active=1
ON CONFLICT(subject_id,canonical_id) DO UPDATE SET
  status='active',
  granted_at_ms=excluded.granted_at_ms,
  revoked_at_ms=NULL;
