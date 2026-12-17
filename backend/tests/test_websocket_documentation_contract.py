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


def test_production_websocket_ack_is_feature_gated_and_durable():
    """The route may advertise ACK only with stable identity, Redis lease and SQLite receipts."""
    main_source = (BACKEND_ROOT / "app" / "main.py").read_text(encoding="utf-8")
    config_source = (BACKEND_ROOT / "app" / "config.py").read_text(encoding="utf-8")
    route_marker = '@application.websocket("/ws/market-data")'
    assert route_marker in main_source
    route_source = main_source.split(route_marker, 1)[1].split(
        "\n    return application", 1
    )[0]

    assert "websocket_consumer_ack_enabled: bool = False" in config_source
    assert 'WEBSOCKET_CONSUMER_ACK_ENABLED", "false"' in config_source
    assert 'ack_consumer_id = "account-v1"' in route_source
    assert 'auth_message.get("consumerId")' not in route_source
    assert "candidate_consumer_id" not in route_source
    assert "consumerAckProtocolVersion" in route_source
    assert "OhlcvAckEventLedger" in route_source
    assert "ack_lease.acquire()" in route_source
    assert "allocate_fencing_token" in route_source
    assert "ack_lease.set_fencing_token(fencing_token)" in route_source
    assert "ack_lease.set_fencing_token(fencing_token)\n                        # Confirm the lease survived the SQLite fence allocation;" in route_source
    assert "ack_ledger.record_sent_event" in route_source
    assert "ack_ledger.resolve_ack(control)" in route_source
    assert "ack_receipt_store.commit_receipt" in route_source
    assert route_source.index("ack_receipt_store.commit_receipt") < route_source.index(
        '"type": "market_data.acknowledged"'
    )
    assert route_source.index("await ack_lease.acquire()") < route_source.index(
        "allocate_fencing_token"
    )
