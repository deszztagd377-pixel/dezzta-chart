import {
  connectMpoFaeWebSocket,
  type MpoFaeServerMessage,
  type MpoFaeStreamState,
  type MpoFaeWebSocketConnection,
} from "./mpofaeWebSocketClient";
import {
  requestMpoFaeWebSocketTicket,
  type MpoFaeProvider,
} from "./mpofaeWebSocketTicket";
import { observeSpotStreamBackground } from "./spotStreamLifecycle";

export interface MpoFaeSelectedInstrument {
  canonicalInstrumentId: string;
}
export interface MpoFaeSelectedPairStreamOptions {
  httpApiBaseUrl: string;
  marketDataApiBaseUrl: string;
  providers: readonly MpoFaeProvider[];
  getIdToken: () => Promise<string>;
  onMessage: (message: MpoFaeServerMessage, instrument: MpoFaeSelectedInstrument) => void;
  onStatus?: (status: MpoFaeStreamState) => void;
  onError?: (error: Error) => void;
  requestTicket?: typeof requestMpoFaeWebSocketTicket;
  connect?: typeof connectMpoFaeWebSocket;
  observeBackground?: typeof observeSpotStreamBackground;
}

export class MpoFaeSelectedPairStream {
  private connection: MpoFaeWebSocketConnection | null = null;
  private removeBackgroundObserver: (() => void) | null = null;
  private generation = 0;

  constructor(private readonly options: MpoFaeSelectedPairStreamOptions) {
    if (!Array.isArray(options.providers) || options.providers.length < 1 || options.providers.length > 4 ||
        new Set(options.providers).size !== options.providers.length) {
      throw new Error("MPOFAE selected-pair stream requires one to four unique providers.");
    }
  }

  private async closeCurrentConnection(): Promise<void> {
    const previous = this.connection;
    if (!previous) return;
    const confirmed = await previous.closeAndWait();
    if (!confirmed) throw new Error("Previous MPOFAE stream shutdown was not confirmed; pair switching is blocked.");
    if (this.connection === previous) this.connection = null;
  }

  async start(instrument: MpoFaeSelectedInstrument): Promise<boolean> {
    if (!instrument || typeof instrument.canonicalInstrumentId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(instrument.canonicalInstrumentId)) {
      throw new Error("MPOFAE selected stream requires a validated canonical instrument ID.");
    }
    const generation = ++this.generation;
    await this.closeCurrentConnection();
    if (generation !== this.generation) return false;
    this.removeBackgroundObserver?.();
    this.removeBackgroundObserver = null;

    const observeBackground = this.options.observeBackground ?? observeSpotStreamBackground;
    const removeObserver = observeBackground(() => {
      if (generation === this.generation) void this.stop().catch(error =>
        this.options.onError?.(error instanceof Error ? error : new Error("MPOFAE background shutdown failed.")),
      );
    });
    if (generation !== this.generation) { removeObserver(); return false; }
    this.removeBackgroundObserver = removeObserver;

    try {
      const token = await this.options.getIdToken();
      if (generation !== this.generation) return false;
      const requestTicket = this.options.requestTicket ?? requestMpoFaeWebSocketTicket;
      const ticket = await requestTicket(
        this.options.httpApiBaseUrl, token, instrument.canonicalInstrumentId, this.options.providers,
      );
      if (generation !== this.generation) return false;
      const connect = this.options.connect ?? connectMpoFaeWebSocket;
      const connection = connect({
        baseUrl: this.options.marketDataApiBaseUrl,
        ticket: ticket.ticket,
        onMessage: message => {
          if (generation === this.generation) this.options.onMessage(message, instrument);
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
      if (generation !== this.generation) return false;
      this.removeBackgroundObserver?.();
      this.removeBackgroundObserver = null;
      throw error;
    }
  }

  async stop(): Promise<void> {
    this.generation += 1;
    await this.closeCurrentConnection();
    this.removeBackgroundObserver?.();
    this.removeBackgroundObserver = null;
    this.options.onStatus?.("closed");
  }

  get state(): MpoFaeStreamState {
    return this.connection?.state ?? "closed";
  }
}
