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
import { disableMpoFaeProviderFeeds, setMpoFaeProviderFeedEnabled } from "./mpofaeProviderControl";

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
  setProviderEnabled?: typeof setMpoFaeProviderFeedEnabled;
  disableProviders?: typeof disableMpoFaeProviderFeeds;
}

export class MpoFaeSelectedPairStream {
  private connection: MpoFaeWebSocketConnection | null = null;
  private removeBackgroundObserver: (() => void) | null = null;
  private generation = 0;
  private enabledProviders: MpoFaeProvider[] = [];
  private operation: Promise<void> = Promise.resolve();

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.operation.then(task, task);
    this.operation = result.then(() => undefined, () => undefined);
    return result;
  }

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

  start(instrument: MpoFaeSelectedInstrument): Promise<boolean> {
    const generation = ++this.generation;
    return this.enqueue(() => this.startInternal(instrument, generation));
  }

  private async startInternal(instrument: MpoFaeSelectedInstrument, generation: number): Promise<boolean> {
    if (!instrument || typeof instrument.canonicalInstrumentId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(instrument.canonicalInstrumentId)) {
      throw new Error("MPOFAE selected stream requires a validated canonical instrument ID.");
    }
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

    let token: string | null = null;
    let enabledProviders: MpoFaeProvider[] = [];
    let controlEnableAttempted = false;
    const setProviderEnabled = this.options.setProviderEnabled ?? setMpoFaeProviderFeedEnabled;
    const disableProviders = this.options.disableProviders ?? disableMpoFaeProviderFeeds;
    try {
      token = await this.options.getIdToken();
      if (generation !== this.generation) return false;

      controlEnableAttempted = true;
      const enableResults = await Promise.allSettled(this.options.providers.map(provider =>
        setProviderEnabled(this.options.httpApiBaseUrl, token as string, provider, true),
      ));
      const blocked: string[] = [];
      const fatal: Error[] = [];
      enableResults.forEach((result, index) => {
        if (result.status === "fulfilled") enabledProviders.push(this.options.providers[index]);
        else {
          const error = result.reason instanceof Error ? result.reason : new Error("MPOFAE provider ON failed.");
          const status = (error as Error & { status?: number }).status;
          if (status === 409) blocked.push(this.options.providers[index] + "=" + error.message);
          else fatal.push(error);
        }
      });

      if (generation !== this.generation) {
        try { await disableProviders(this.options.httpApiBaseUrl, token); this.enabledProviders = []; }
        catch (shutdownError) { this.enabledProviders = [...this.options.providers]; this.options.onError?.(shutdownError instanceof Error ? shutdownError : new Error("MPOFAE OFF after superseded ON was not confirmed.")); }
        return false;
      }
      if (fatal.length) throw fatal[0];
      if (enabledProviders.length === 0) {
        throw new Error("No MPOFAE provider passed its rights, global-control and account-ON gates: " + blocked.join("; "));
      }

      this.enabledProviders = [...enabledProviders];
      const requestTicket = this.options.requestTicket ?? requestMpoFaeWebSocketTicket;
      const ticket = await requestTicket(
        this.options.httpApiBaseUrl, token, instrument.canonicalInstrumentId, enabledProviders,
      );
      if (generation !== this.generation) {
        await disableProviders(this.options.httpApiBaseUrl, token);
        this.enabledProviders = [];
        return false;
      }

      this.enabledProviders = [...ticket.providers];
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
          if (generation === this.generation) this.connection = null;
        },
      });
      this.connection = connection;
      return true;
    } catch (error) {
      if (generation !== this.generation) {
        if (token && controlEnableAttempted) {
          try { await disableProviders(this.options.httpApiBaseUrl, token); this.enabledProviders = []; }
          catch (shutdownError) { this.enabledProviders = [...this.options.providers]; this.options.onError?.(shutdownError instanceof Error ? shutdownError : new Error("MPOFAE OFF after superseded ON was not confirmed.")); }
        }
        return false;
      }
      if (token && controlEnableAttempted) {
        try {
          await disableProviders(this.options.httpApiBaseUrl, token);
          this.enabledProviders = [];
        } catch (shutdownError) {
          this.enabledProviders = [...this.options.providers];
          this.options.onError?.(shutdownError instanceof Error ? shutdownError : new Error("MPOFAE cleanup OFF was not confirmed."));
        }
      }
      this.removeBackgroundObserver?.();
      this.removeBackgroundObserver = null;
      throw error;
    }
  }

  stop(): Promise<void> {
    const generation = ++this.generation;
    return this.enqueue(() => this.stopInternal(generation));
  }

  private async stopInternal(_generation: number): Promise<void> {
    const previous = this.connection;
    const closePromise = previous ? previous.closeAndWait(2_500) : Promise.resolve(true);
    if (this.enabledProviders.length > 0) {
      const token = await this.options.getIdToken();
      const disableProviders = this.options.disableProviders ?? disableMpoFaeProviderFeeds;
      await disableProviders(this.options.httpApiBaseUrl, token);
      this.enabledProviders = [];
    }
    const closeConfirmed = await closePromise;
    if (!closeConfirmed) throw new Error("MPOFAE local WebSocket shutdown was not confirmed.");
    if (this.connection === previous) this.connection = null;
    this.removeBackgroundObserver?.();
    this.removeBackgroundObserver = null;
    this.options.onStatus?.("closed");
  }

  get state(): MpoFaeStreamState {
    return this.connection?.state ?? "closed";
  }

  get requiresOffConfirmation(): boolean {
    return this.enabledProviders.length > 0;
  }
}
