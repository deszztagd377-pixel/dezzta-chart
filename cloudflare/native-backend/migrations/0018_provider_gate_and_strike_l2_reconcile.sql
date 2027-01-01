-- Reconcile provider readiness diagnostics with internal approval gates and
-- Strike's documented public market-data capability. No feed is enabled here.
-- Strike's published market API documents aggregated L2 depth and trades, not MBO.
UPDATE provider_catalog_sync_state
SET last_error_code='mbo_endpoint_not_documented',
    last_error_detail='Strike official public market documentation describes aggregated depth snapshots/updates and executed trade streams. It does not document individual-order MBO/L3 events. This is a documented capability boundary, not a provider rejection; keep Strike MBO unavailable.',
    updated_at_ms=unixepoch() * 1000
WHERE provider='strike_finance' AND dataset='MBO_L3';

INSERT OR IGNORE INTO provider_catalog_sync_state
  (provider,dataset,sync_state,item_count,last_error_code,updated_at_ms,last_error_detail)
VALUES
  ('strike_finance','L2_AND_TRADES','pending',0,'internal_provider_gate_not_configured',
   unixepoch() * 1000,
   'DEZZTA internal Worker approval flags are not enabled. This does not mean Strike rejected the connection. Rights, terms and zero-cost review must be evidenced before production relay.');

UPDATE provider_catalog_sync_state
SET last_error_code='internal_provider_gate_not_configured',
    last_error_detail='DEZZTA internal Worker approval flags are not enabled. This is not a provider rejection or upstream connection failure. Public API access is documented, but third-party redistribution rights, provider terms and zero-cost review remain unverified.',
    updated_at_ms=unixepoch() * 1000
WHERE provider IN ('lighter','alcor_exchange','hibachi')
  AND sync_state='blocked'
  AND last_error_code='rights_verification_required';
