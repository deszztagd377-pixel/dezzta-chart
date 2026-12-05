from pathlib import Path
import re


def test_synthetic_websocket_lifetime_probe_is_bounded_and_beats_idle_timeout():
    source_path = (
        Path(__file__).resolve().parents[2]
        / "poc"
        / "vercel_ws"
        / "index.py"
    )
    source = source_path.read_text(encoding="utf-8")

    idle_match = re.search(r"IDLE_TIMEOUT_SECONDS\s*=\s*([0-9.]+)", source)
    heartbeat_match = re.search(
        r"HEARTBEAT_INTERVAL_MS\s*=\s*(\d+)", source
    )
    probe_limit_match = re.search(r"PROBE_LIMIT_MS\s*=\s*(\d+)", source)

    assert idle_match is not None
    assert heartbeat_match is not None
    assert probe_limit_match is not None

    idle_ms = float(idle_match.group(1)) * 1000
    heartbeat_ms = int(heartbeat_match.group(1))
    probe_limit_ms = int(probe_limit_match.group(1))

    # Heartbeats must remain comfortably below the application idle timeout.
    assert heartbeat_ms <= idle_ms / 2
    # Keep the synthetic observation below the configured 300-second function
    # ceiling, with a useful margin, and above the server's 25-second idle timeout.
    assert idle_ms < probe_limit_ms <= 300_000
    assert 240_000 <= probe_limit_ms <= 270_000
    assert 'type:"lifetime_probe_started"' in source
    assert 'type:"websocket_close"' in source
    assert "performance.now()" in source
    assert "setInterval" in source
    assert "clearInterval" in source
    assert 'socket.close(1000, "bounded synthetic probe complete")' in source
    # Hidden tabs can throttle browser timers; invalidate instead of claiming a false duration.
    assert 'document.addEventListener("visibilitychange"' in source
    assert "if (document.hidden && probeStartedAt !== null)" in source
    assert 'stopProbe("page_hidden_probe_invalidated")' in source
    assert 'socket.close(1000, "probe invalidated: page hidden")' in source

    # A connecting socket must lock the Connect control until open or close;
    # otherwise repeated taps can orphan a still-connecting WebSocket.
    assert "const setState = (value, connected, connecting = false)" in source
    assert "connectButton.disabled = connected || connecting" in source
    assert 'setState("Connecting…", false, true)' in source
    assert "disconnectButton.disabled = !(connected || connecting)" in source
    error_match = re.search(
        r'socket\.addEventListener\("error", \(\) => \{([\s\S]*?)\n    \}\);',
        source,
    )
    assert error_match is not None
    error_handler = error_match.group(1)
    assert 'setState("Connection error", false)' not in error_handler
    assert 'waiting for close' in error_handler

    # An idle_timeout message can arrive just before the WebSocket close event.
    # The UI must wait for that authoritative close event before enabling Connect.
    idle_handler_start = source.index('if (message.type === "idle_timeout") {')
    idle_handler_end = source.index("        }", idle_handler_start)
    idle_handler = source[idle_handler_start:idle_handler_end]
    assert 'setState("Server closed idle session", false)' not in idle_handler
    assert 'waiting for close' in idle_handler
