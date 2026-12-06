"""Explicit browser/native Origin policy for WebSocket ticket issuance.

Browser requests must carry an exact configured Origin. Native Android requests
may omit Origin only when they identify the native transport explicitly; the
route still requires a verified Firebase Bearer identity.
"""

from collections.abc import Sequence


def validate_websocket_ticket_origin(
    *,
    origin: str | None,
    native_client: str | None,
    app_env: str,
    allowed_origins: Sequence[str],
) -> None:
    """Raise ValueError unless the request matches the browser/native contract.

    Non-production environments retain Origin-optional behavior for local
    integration tests. Production never treats a missing Origin as browser
    traffic: it requires the explicit X-Dezzta-Client: android marker.
    """
    if origin is not None:
        if origin not in allowed_origins:
            raise ValueError("Origin is not allowlisted.")
        return

    if app_env.strip().lower() == "production" and (
        not isinstance(native_client, str)
        or native_client.strip().lower() != "android"
    ):
        raise ValueError("Production requests without Origin must identify Android.")
