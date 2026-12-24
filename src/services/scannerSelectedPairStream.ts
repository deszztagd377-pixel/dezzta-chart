import {
  connectSpotWebSocket,
  type SpotMarketEvent,
  type SpotStreamStatus,
  type SpotWebSocketConnection,
} from "./spotWebSocketClient";
import { requestSpotWebSocketTicket } from "./spotWebSocketTicket";
import { observeSpotStreamBackground, waitForPreviousSpotStreamShutdown } from "./spotStreamLifecycle";

export interface ScannerLiveInstrument {
  canonicalInstrumentId: string;
  rawSymbol: string;
}

export interface ScannerSelectedPairStreamOptions {
  httpApiBaseUrl: string;
  marketDataApiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onEvent: (event: SpotMarketEvent, instrument: ScannerLiveInstrument) => void;
  onStatus?: (status: SpotStreamStatus) => void;
  onError?: (error: Error) => void;
  requestTicket?: typeof requestSpotWebSocketTicket;
  connect?: typeof connectSpotWebSocket;
  observeBackground?: typeof observeSpotStreamBackground;
}

export class ScannerSelectedPairStream {
  private connection: SpotWebSocketConnection | null = null;
  private closingConnection: SpotWebSocketConnection | null = null;
  private closePromise: Promise<void> | null = null;
  private removeBackgroundObserver: (() => void) | null = null;
  private generation = 0;

  private async closeCurrentConnection(): Promise<void> {
    const previous = this.connection;
    if (!previous) return;
    if (this.closingConnection === previous && this.closePromise) {
      return this.closePromise;
    }

    this.closingConnection = previous;
    const closing = waitForPreviousSpotStreamShutdown(previous)
      .then(() => {
        if (this.connection === previous) this.connection = null;
      })
      .finally(() => {
        if (this.closingConnection === previous) {
          this.closingConnection = null;
          this.closePromise = null;
        }
      });
    this.closePromise = closing;
    return closing;
  }

  constructor(private readonly options: ScannerSelectedPairStreamOptions) {}

  async start(instrument: ScannerLiveInstrument): Promise<boolean> {
    if (!/^[A-Z0-9]{5,24}$/.test(instrument.rawSymbol) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(instrument.canonicalInstrumentId)) {
      throw new Error("Scanner live stream requires a validated instrument identity.");
    }

    const generation = ++this.generation;
    // Keep the previous connection and its background observer until shutdown
    // is confirmed. Concurrent pair changes share the same close promise.
    await this.closeCurrentConnection();
    if (generation !== this.generation) return false;
    this.removeBackgroundObserver?.();
    this.removeBackgroundObserver = null;

    // Arm background cancellation before any asynchronous authentication or
    // ticket request. Otherwise the app can background while start() is pending
    // and the socket may be opened after the global OFF lifecycle has fired.
    const observeBackground = this.options.observeBackground ?? observeSpotStreamBackground;
    const removeBackgroundObserver = observeBackground(() => {
      if (generation !== this.generation) return;
      void this.stop().catch(error => {
        this.options.onError?.(error instanceof Error ? error : new Error("Scanner stream shutdown failed."));
      });
    });
    if (generation !== this.generation) {
      removeBackgroundObserver();
      return false;
    }
    this.removeBackgroundObserver = removeBackgroundObserver;

    try {
      const idToken = await this.options.getIdToken();
      if (generation !== this.generation) return false;
      const requestTicket = this.options.requestTicket ?? requestSpotWebSocketTicket;
      const ticket = await requestTicket(
        this.options.httpApiBaseUrl,
        idToken,
        instrument.rawSymbol,
        instrument.canonicalInstrumentId,
      );
      if (generation !== this.generation) return false;

      const connect = this.options.connect ?? connectSpotWebSocket;
      const connection = connect({
        baseUrl: this.options.marketDataApiBaseUrl,
        symbol: instrument.rawSymbol,
        ticket,
        onEvent: event => {
          if (generation !== this.generation) return;
          this.options.onEvent(event, instrument);
        },
        onStatus: status => {
          if (generation === this.generation) this.options.onStatus?.(status);
        },
        onError: error => {
          if (generation === this.generation) this.options.onError?.(error);
        },
        onClose: () => {
          if (generation !== this.generation) return;
          this.connection = null;
          this.removeBackgroundObserver?.();
          this.removeBackgroundObserver = null;
        },
      });
      this.connection = connection;
      return true;
    } catch (error) {
      // A stale generation has already been superseded by a newer pair or OFF.
      // Ignore its late failure and leave the newer generation untouched.
      if (generation !== this.generation) return false;
      // A failed current setup must not retain an observer for a socket that
      // never became active.
      this.removeBackgroundObserver?.();
      this.removeBackgroundObserver = null;
      throw error;
    }
  }

  async stop(): Promise<void> {
    this.generation += 1;
    // Retain the observer and connection if close confirmation fails so a
    // later explicit stop can retry instead of orphaning a live socket.
    await this.closeCurrentConnection();
    this.removeBackgroundObserver?.();
    this.removeBackgroundObserver = null;
    this.options.onStatus?.("closed");
  }

  get state(): SpotStreamStatus {
    return this.connection?.state ?? "closed";
  }
}
