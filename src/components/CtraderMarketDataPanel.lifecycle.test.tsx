// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  user: { uid: "owner" },
  status: "signed-in",
  getIdToken: vi.fn(async () => "owner-token"),
}));
const services = vi.hoisted(() => ({
  getServerState: vi.fn(),
  setServerEnabled: vi.fn(),
  requestTicket: vi.fn(),
  connect: vi.fn(),
  observeBackground: vi.fn(() => () => {}),
}));

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../services/ctraderWebSocketClient", () => ({
  connectCtraderWebSocket: services.connect,
}));
vi.mock("../services/ctraderWebSocketTicket", () => ({
  requestCtraderWebSocketTicket: services.requestTicket,
}));
vi.mock("../services/ctraderMarketView", () => ({
  assessCtraderObservationFreshness: () => ({ status: "unavailable" }),
  explainCtraderMarketEvidence: () => "No provider event yet.",
  readCtraderMarketView: () => ({ kind: "unavailable" }),
}));
vi.mock("../services/spotStreamLifecycle", () => ({
  observeCtraderStreamBackground: services.observeBackground,
}));
vi.mock("../services/ctraderServerControl", () => ({
  getCtraderOperationalState: (state: { enabled: boolean; readiness: { ready: boolean } } | null) =>
    !state ? "unknown" : !state.enabled ? "off_healthy" : state.readiness.ready ? "on_ready" : "on_unready",
  getCtraderServerState: services.getServerState,
  setCtraderServerEnabled: services.setServerEnabled,
}));

import CtraderMarketDataPanel from "./CtraderMarketDataPanel";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
  if (!found) throw new Error("Missing button: " + label);
  return found;
}
function serverState(enabled: boolean, revision: number) {
  return {
    schema_version: 1,
    provider: "ctrader_open_api",
    enabled,
    revision,
    updatedAtMs: 1_800_000_000_000 + revision,
    readiness: {
      credentialsConfigured: true,
      sourceApproved: true,
      providerTermsVerified: true,
      zeroCostBillingVerified: true,
      symbolsConfigured: true,
      missingConfiguration: [],
      ready: true,
    },
  };
}

describe("CtraderMarketDataPanel account feed OFF lifecycle", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    auth.getIdToken.mockReset().mockResolvedValue("owner-token");
    services.getServerState.mockReset().mockResolvedValue(serverState(true, 1));
    services.setServerEnabled.mockReset().mockResolvedValue(serverState(false, 2));
    services.requestTicket.mockReset();
    services.connect.mockReset();
    services.observeBackground.mockReset().mockReturnValue(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("closes an already-open local cTrader socket before waiting for server ACCOUNT FEED OFF", async () => {
    const remoteOff = deferred<ReturnType<typeof serverState>>();
    const connection = {
      close: vi.fn(),
      closeAndWait: vi.fn(async () => true),
      state: "subscribed" as const,
    };
    services.requestTicket.mockResolvedValue("a".repeat(64));
    services.connect.mockReturnValue(connection);
    services.setServerEnabled.mockReturnValue(remoteOff.promise);

    await act(async () => {
      root.render(
        <CtraderMarketDataPanel
          apiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => {
      button(container, "Connect live").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.connect).toHaveBeenCalledOnce();

    await act(async () => {
      button(container, "ACCOUNT FEED OFF").click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(connection.closeAndWait).toHaveBeenCalledOnce();
    expect(services.setServerEnabled).toHaveBeenCalledWith(
      "https://api.example.test",
      "owner-token",
      false,
    );
    expect(button(container, "Connect live").disabled).toBe(true);

    await act(async () => {
      remoteOff.resolve(serverState(false, 2));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(button(container, "Connect live").disabled).toBe(true);
  });

  it("invalidates an in-flight ticket request before ACCOUNT FEED OFF can be followed by a late socket open", async () => {
    const ticket = deferred<string>();
    services.requestTicket.mockReturnValue(ticket.promise);

    await act(async () => {
      root.render(
        <CtraderMarketDataPanel
          apiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    await act(async () => {
      button(container, "Connect live").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.requestTicket).toHaveBeenCalledWith(
      "https://api.example.test",
      "owner-token",
      "EURUSD",
    );

    await act(async () => {
      button(container, "ACCOUNT FEED OFF").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.setServerEnabled).toHaveBeenCalledWith(
      "https://api.example.test",
      "owner-token",
      false,
    );

    await act(async () => {
      ticket.resolve("a".repeat(64));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.connect).not.toHaveBeenCalled();
    expect(button(container, "Connect live").disabled).toBe(true);
  });
  it("ignores late status, error and market events after the socket has been disconnected", async () => {
    const connection = {
      close: vi.fn(),
      closeAndWait: vi.fn(async () => true),
      state: "subscribed" as const,
    };
    services.requestTicket.mockResolvedValue("b".repeat(64));
    services.connect.mockReturnValue(connection);

    await act(async () => {
      root.render(
        <CtraderMarketDataPanel
          apiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => {
      button(container, "Connect live").click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const callbacks = services.connect.mock.calls[0][0];
    await act(async () => {
      button(container, "Disconnect / OFF").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(connection.closeAndWait).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Event diterima: 0");

    await act(async () => {
      callbacks.onStatus("subscribed");
      callbacks.onError(new Error("late-detached-session-error"));
      callbacks.onEvent({
        provider: "ctrader_open_api",
        type: "spot_quote",
        symbol: "EURUSD",
        sequenceAvailable: false,
        receivedAtMs: 1_800_000_000_000,
        bid: "1.08765",
        ask: "1.08779",
      });
    });

    expect(container.textContent).toContain("Event diterima: 0");
    expect(container.textContent).not.toContain("late-detached-session-error");
    expect(container.querySelector(".ctrader-market-data-panel__heading strong")?.textContent).toBe("CLOSED");
  });


  it("shows the exact missing cTrader readiness gates without exposing credential values", async () => {
    const missingConfiguration = [
      "CTRADER_CLIENT_ID",
      "CTRADER_CLIENT_SECRET",
      "CTRADER_REFRESH_TOKEN",
      "CTRADER_ACCOUNT_ID",
      "CTRADER_ALLOWED_SYMBOLS",
      "CTRADER_SOURCE_APPROVED",
      "CTRADER_PROVIDER_TERMS_VERIFIED",
      "CTRADER_ZERO_COST_BILLING_VERIFIED",
    ];
    const blocked = serverState(false, 3);
    blocked.readiness = {
      credentialsConfigured: false,
      sourceApproved: false,
      providerTermsVerified: false,
      zeroCostBillingVerified: false,
      symbolsConfigured: false,
      missingConfiguration,
      ready: false,
    };
    services.getServerState.mockResolvedValue(blocked);

    await act(async () => {
      root.render(
        <CtraderMarketDataPanel
          apiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Konfigurasi cTrader belum lengkap");
    for (const key of missingConfiguration) {
      expect(container.textContent).toContain(key);
    }
    expect(container.textContent).not.toContain("view-only-refresh-token");
  });

});
