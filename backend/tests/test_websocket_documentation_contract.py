from pathlib import Path

from app.websocket_tickets import WEBSOCKET_TICKET_TTL_SECONDS


BACKEND_ROOT = Path(__file__).resolve().parents[1]


def test_backend_readme_matches_single_use_websocket_ticket_contract():
    readme = (BACKEND_ROOT / "README.md").read_text(encoding="utf-8")
    normalized = readme.lower()

    assert "post /v1/auth/websocket-ticket" in normalized
    assert "authorization: bearer firebase_id_token" in normalized
    assert '{"type":"auth","ticket":"one_time_websocket_ticket"}' in normalized
    assert f"current ticket ttl is {WEBSOCKET_TICKET_TTL_SECONDS} seconds" in normalized
    assert "non-production compatibility path" in normalized
    assert "not yet\nimplemented" not in normalized


def test_documented_ticket_endpoint_and_production_legacy_auth_gate_exist_in_source():
    main_source = (BACKEND_ROOT / "app" / "main.py").read_text(encoding="utf-8")

    assert '@application.post("/v1/auth/websocket-ticket"' in main_source
    assert (
        'if config.app_env.strip().lower() == "production" '
        'or not isinstance(supplied_token, str) or not supplied_token:'
    ) in main_source


def test_production_websocket_ack_remains_disabled_until_durable_fencing_is_integrated():
    """Prevent advertising ACK before the route owns a durable consumer lifecycle."""
    main_source = (BACKEND_ROOT / "app" / "main.py").read_text(encoding="utf-8")
    route_marker = '@application.websocket("/ws/market-data")'
    assert route_marker in main_source
    route_source = main_source.split(route_marker, 1)[1].split(
        "\n    return application", 1
    )[0]

    # The ACK ledger and SQLite receipt store are tested primitives, not a
    # production protocol. Enabling the wire contract requires stable consumer
    # identity, a fencing lease, durable receipt commit, replay/reconnect
    # semantics, and route-level end-to-end coverage in the same change.
    assert "market_data.ack" not in route_source
    assert "consumerAckProtocolVersion" not in route_source
    assert "OhlcvAckEventLedger" not in route_source
    assert "SQLiteOhlcvConsumerReceiptStore" not in route_source
