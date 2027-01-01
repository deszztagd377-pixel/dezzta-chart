-- Reconcile internal provider gate diagnostics with Strike's documented public L3 MBO feed.
-- No feed, provider mapping, or account opt-in is enabled by this migration.
UPDATE provider_catalog_sync_state
SET sync_state='pending',
    item_count=0,
    last_error_code='internal_provider_gate_not_configured',
    last_error_detail='Strike Finance documents a public unauthenticated L3 market-by-order snapshot and sequenced order lifecycle WebSocket. DEZZTA production relay remains pending its internal source/terms/zero-cost approval flags; this is not provider rejection.',
    updated_at_ms=unixepoch() * 1000
WHERE provider='strike_finance' AND dataset='MBO_L3';

INSERT OR IGNORE INTO provider_catalog_sync_state
  (provider,dataset,sync_state,item_count,last_error_code,updated_at_ms,last_error_detail)
VALUES
  ('strike_finance','MBO_L3','pending',0,'internal_provider_gate_not_configured',
   unixepoch() * 1000,
   'Strike public L3 MBO is documented. DEZZTA internal approval flags remain disabled; no production feed is activated.');

UPDATE provider_catalog_sync_state
SET last_error_code='internal_provider_gate_not_configured',
    last_error_detail='DEZZTA internal Worker approval flags are not enabled. This is not a provider rejection or upstream connection failure. Provider terms, intended application use and zero-cost review remain unverified.',
    updated_at_ms=unixepoch() * 1000
WHERE provider IN ('lighter','alcor_exchange','hibachi')
  AND sync_state='blocked'
  AND last_error_code='rights_verification_required';
