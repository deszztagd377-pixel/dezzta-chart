-- Preserve sanitized per-endpoint Binance Spot catalogue failures so a scheduled
-- Worker run can be diagnosed from D1 even when runtime log export is unavailable.
-- This column contains host/outcome/status only; never request URLs, headers or secrets.
ALTER TABLE provider_catalog_sync_state ADD COLUMN last_error_detail TEXT
  CHECK (last_error_detail IS NULL OR length(last_error_detail) <= 2048);
