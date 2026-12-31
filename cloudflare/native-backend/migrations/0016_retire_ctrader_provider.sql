-- cTrader has been removed from the active provider roster.
-- Retain the Durable Object binding and control tables only for legacy shutdown compatibility.
UPDATE ctrader_market_data_control
SET enabled = 0,
    revision = revision + 1,
    updated_at_ms = unixepoch() * 1000,
    updated_by = 'provider_retired_2026_12_31'
WHERE id = 1;

UPDATE account_market_feed_controls
SET enabled = 0,
    revision = revision + 1,
    updated_at_ms = unixepoch() * 1000
WHERE provider = 'ctrader_open_api' AND enabled = 1;

DELETE FROM ctrader_websocket_tickets;

UPDATE provider_catalog_sync_state
SET sync_state = 'blocked',
    item_count = 0,
    last_success_at_ms = NULL,
    last_error_code = 'provider_retired',
    last_error_detail = 'cTrader is retired from the DEZZTA CHART provider roster.',
    updated_at_ms = unixepoch() * 1000
WHERE provider = 'ctrader_open_api';
