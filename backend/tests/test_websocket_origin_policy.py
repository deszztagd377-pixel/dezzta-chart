from app.websocket_origin_policy import validate_websocket_ticket_origin


def test_browser_origin_requires_exact_allowlist_match():
    validate_websocket_ticket_origin(
        origin="https://chart.example.test",
        native_client=None,
        app_env="production",
        allowed_origins=("https://chart.example.test",),
    )


def test_browser_origin_rejects_unlisted_origin():
    try:
        validate_websocket_ticket_origin(
            origin="https://attacker.example",
            native_client=None,
            app_env="production",
            allowed_origins=("https://chart.example.test",),
        )
    except ValueError:
        return
    raise AssertionError("unlisted browser Origin must be rejected")


def test_production_rejects_missing_origin_without_native_marker():
    try:
        validate_websocket_ticket_origin(
            origin=None,
            native_client=None,
            app_env="production",
            allowed_origins=("https://chart.example.test",),
        )
    except ValueError:
        return
    raise AssertionError("missing production Origin must not be accepted implicitly")


def test_production_allows_explicit_android_without_origin():
    validate_websocket_ticket_origin(
        origin=None,
        native_client="android",
        app_env="production",
        allowed_origins=("https://chart.example.test",),
    )


def test_android_marker_does_not_override_a_disallowed_origin():
    try:
        validate_websocket_ticket_origin(
            origin="https://attacker.example",
            native_client="android",
            app_env="production",
            allowed_origins=("https://chart.example.test",),
        )
    except ValueError:
        return
    raise AssertionError("native marker must not bypass Origin allowlist")


def test_nonproduction_keeps_origin_optional_for_local_clients():
    validate_websocket_ticket_origin(
        origin=None,
        native_client=None,
        app_env="test",
        allowed_origins=(),
    )
