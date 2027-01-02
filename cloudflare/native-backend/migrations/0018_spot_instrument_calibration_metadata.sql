-- Preserve the exact provider-published Binance Spot instrument filters used by GLPE calibration.
-- Empty metadata remains explicitly unverified; this migration never changes feed controls.
ALTER TABLE spot_provider_mappings
  ADD COLUMN calibration_metadata_json TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(calibration_metadata_json) AND length(calibration_metadata_json) <= 8192);
