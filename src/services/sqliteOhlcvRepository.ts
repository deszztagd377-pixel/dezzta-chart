import type { SQLiteDBConnection, capTask } from '@capacitor-community/sqlite';
import type { ChartData } from '../types';
import type { OhlcvBarDto, OhlcvSnapshotMessage } from '../types/ohlcv';
import type { OhlcvProvenance } from '../types/marketDataProtocol';
import {
  isOhlcvSha256,
  isValidOhlcvDurableMetadata,
  isValidOhlcvProvenance,
} from '../types/marketDataProtocol';
import type { OhlcvStreamUpdateMessage } from './ohlcvStreamProtocol';
import {
  getMarketSeriesIdentityKey,
  isSameMarketSeriesIdentity,
  validateMarketSeriesIdentity,
  type MarketSeriesIdentity,
} from './marketDataStore';
import {
  parseOhlcvSnapshot,
  toChartCandles,
  type OhlcvSeriesIdentity,
} from '../utils/ohlcvAdapter';

export const SQLITE_OHLCV_DATABASE_NAME = 'dezzta_market_data';
export const SQLITE_OHLCV_SCHEMA_VERSION = 2;
export const SQLITE_OHLCV_MAX_BARS_PER_SERIES = 5_000;
const SQLITE_INT64_MAX = 9_223_372_036_854_775_807n;

type SqliteRow = Record<string, unknown>;

export interface OhlcvSqliteDatabase {
  query(statement: string, values?: unknown[]): Promise<{ values?: SqliteRow[] }>;
  executeTransaction(tasks: capTask[]): Promise<unknown>;
}

export type OhlcvSqliteDatabaseProvider = () => Promise<{
  database: OhlcvSqliteDatabase;
  save?: () => Promise<void>;
}>;

export interface CachedOhlcvSeries {
  snapshot: OhlcvSnapshotMessage;
  candles: ChartData[];
  highWaterCursor?: string;
  updatedAtMs: number;
}

function isSqliteCursor(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(value)) return false;
  try {
    return BigInt(value) <= SQLITE_INT64_MAX;
  } catch {
    return false;
  }
}

function getProviderIdentity(identity: MarketSeriesIdentity): OhlcvSeriesIdentity {
  return {
    provider: identity.provider ?? 'databento',
    seriesType: identity.seriesType ?? 'contract',
    dataset: identity.dataset,
    publisherId: identity.publisherId,
    instrumentId: identity.instrumentId,
    rawSymbol: identity.rawSymbol,
    timeframe: identity.timeframe,
    bucketPolicy: identity.bucketPolicy,
    calendarId: identity.calendarId,
    calendarVersion: identity.calendarVersion,
  };
}

function assertProvenanceMatchesIdentity(
  provenance: OhlcvProvenance,
  identity: MarketSeriesIdentity,
): void {
  if (provenance.mode !== 'provider') {
    throw new Error('Only provider-sourced OHLCV may be written to the durable market-data cache.');
  }
  const provider = identity.provider ?? 'databento';
  if ((provenance.provider !== null && provenance.provider !== provider) ||
      (provenance.dataset !== null && provenance.dataset !== identity.dataset)) {
    throw new Error('OHLCV provenance does not match the canonical series identity.');
  }
}

function parseStoredJson<T>(value: unknown, label: string): T {
  if (typeof value !== 'string') throw new Error(`SQLite ${label} is not stored as text.`);
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error(`SQLite ${label} contains invalid JSON.`);
  }
}

function trimTasks(seriesKey: string, maxBars: number): capTask[] {
  return [{
    statement: `DELETE FROM ohlcv_bars
      WHERE series_key = ?
        AND ts_start_ns NOT IN (
          SELECT ts_start_ns FROM ohlcv_bars
          WHERE series_key = ?
          ORDER BY CAST(ts_start_ns AS INTEGER) DESC
          LIMIT ?
        )`,
    values: [seriesKey, seriesKey, maxBars],
  }];
}

async function createCapacitorSqliteProvider(): Promise<{
  database: OhlcvSqliteDatabase;
  save?: () => Promise<void>;
}> {
  const [{ Capacitor }, { CapacitorSQLite, SQLiteConnection }] = await Promise.all([
    import('@capacitor/core'),
    import('@capacitor-community/sqlite'),
  ]);
  const platform = Capacitor.getPlatform();
  if (platform === 'web') {
    const { defineCustomElements } = await import('jeep-sqlite/loader');
    await defineCustomElements(window);
    if (!document.querySelector('jeep-sqlite')) {
      const element = document.createElement('jeep-sqlite');
      element.style.display = 'none';
      (document.body ?? document.documentElement).appendChild(element);
    }
    await customElements.whenDefined('jeep-sqlite');
  }

  const connection = new SQLiteConnection(CapacitorSQLite);
  await connection.checkConnectionsConsistency();
  if (platform === 'web') await connection.initWebStore();

  const existing = await connection.isConnection(SQLITE_OHLCV_DATABASE_NAME, false);
  let database: SQLiteDBConnection;
  if (existing.result) {
    database = await connection.retrieveConnection(SQLITE_OHLCV_DATABASE_NAME, false);
  } else {
    database = await connection.createConnection(
      SQLITE_OHLCV_DATABASE_NAME,
      false,
      'no-encryption',
      SQLITE_OHLCV_SCHEMA_VERSION,
      false,
    );
  }

  const openState = await database.isDBOpen();
  if (!openState.result) await database.open();
  await database.execute('PRAGMA foreign_keys = ON;');

  return {
    database: {
      query: async (statement, values) => {
        const result = await database.query(statement, values as unknown[] | undefined);
        return { values: (result.values ?? []) as SqliteRow[] };
      },
      executeTransaction: (tasks) => database.executeTransaction(tasks),
    },
    ...(platform === 'web'
      ? { save: () => connection.saveToStore(SQLITE_OHLCV_DATABASE_NAME) }
      : {}),
  };
}

/**
 * Durable provider OHLCV repository backed by the Capacitor SQLite plugin.
 * Exact decimal and nanosecond transport values are retained as JSON strings;
 * chart-engine numbers are derived only when a cached series is read.
 */
export class SqliteOhlcvRepository {
  private ready: Promise<{ database: OhlcvSqliteDatabase; save?: () => Promise<void> }> | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly provider: OhlcvSqliteDatabaseProvider = createCapacitorSqliteProvider,
    private readonly maxBarsPerSeries = SQLITE_OHLCV_MAX_BARS_PER_SERIES,
    private readonly now: () => number = Date.now,
  ) {
    if (!Number.isSafeInteger(maxBarsPerSeries) ||
        maxBarsPerSeries < 1 ||
        maxBarsPerSeries > SQLITE_OHLCV_MAX_BARS_PER_SERIES) {
      throw new Error(`SQLite OHLCV retention must be between 1 and ${SQLITE_OHLCV_MAX_BARS_PER_SERIES} bars.`);
    }
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(operation, operation);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async getReadyDatabase(): Promise<{
    database: OhlcvSqliteDatabase;
    save?: () => Promise<void>;
  }> {
    if (!this.ready) {
      this.ready = this.provider()
        .then(async (provider) => {
          const versionResult = await provider.database.query('PRAGMA user_version;');
          const version = Number(versionResult.values?.[0]?.user_version ?? 0);
          if (!Number.isSafeInteger(version) || version < 0 || version > SQLITE_OHLCV_SCHEMA_VERSION) {
            throw new Error(`Unsupported local OHLCV SQLite schema version: ${String(version)}.`);
          }
          if (version === 0) {
            const tasks: capTask[] = [
              {
                statement: `CREATE TABLE IF NOT EXISTS ohlcv_series (
                  series_key TEXT PRIMARY KEY NOT NULL,
                  identity_json TEXT NOT NULL,
                  generation_id TEXT,
                  high_water_cursor TEXT,
                  last_event_cursor TEXT,
                  retention_floor_cursor TEXT,
                  snapshot_digest TEXT,
                  provenance_json TEXT NOT NULL,
                  updated_at_ms INTEGER NOT NULL
                )`,
              },
              {
                statement: `CREATE TABLE IF NOT EXISTS ohlcv_bars (
                  series_key TEXT NOT NULL,
                  ts_start_ns TEXT NOT NULL,
                  bar_json TEXT NOT NULL,
                  sequence INTEGER NOT NULL CHECK(sequence >= 0),
                  is_final INTEGER NOT NULL CHECK(is_final IN (0, 1)),
                  PRIMARY KEY(series_key, ts_start_ns),
                  FOREIGN KEY(series_key) REFERENCES ohlcv_series(series_key) ON DELETE CASCADE
                )`,
              },
              {
                statement: 'CREATE INDEX IF NOT EXISTS idx_ohlcv_bars_series_ts ON ohlcv_bars(series_key, ts_start_ns)',
              },
              { statement: 'PRAGMA user_version = 2' },
            ];
            await provider.database.executeTransaction(tasks);
            await provider.save?.();
          } else if (version === 1) {
            await provider.database.executeTransaction([
              { statement: 'ALTER TABLE ohlcv_series ADD COLUMN last_event_cursor TEXT' },
              { statement: 'UPDATE ohlcv_series SET last_event_cursor = high_water_cursor WHERE last_event_cursor IS NULL' },
              { statement: 'PRAGMA user_version = 2' },
            ]);
            await provider.save?.();
          }
          return provider;
        })
        .catch((error) => {
          this.ready = null;
          throw error;
        });
    }
    return this.ready;
  }

  async initialize(): Promise<void> {
    await this.exclusive(async () => {
      await this.getReadyDatabase();
    });
  }

  async persistSnapshot(
    identity: MarketSeriesIdentity,
    input: OhlcvSnapshotMessage,
  ): Promise<boolean> {
    return this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      const snapshot = parseOhlcvSnapshot(input);
      if (snapshot.state === 'unavailable' || snapshot.bars.length === 0) return false;
      if (!isValidOhlcvProvenance(snapshot.provenance) || snapshot.provenance.mode !== 'provider') return false;
      assertProvenanceMatchesIdentity(snapshot.provenance, identity);
      toChartCandles(snapshot, getProviderIdentity(identity));

      const durableMetadata = {
        generationId: snapshot.generationId,
        highWaterCursor: snapshot.highWaterCursor,
        retentionFloorCursor: snapshot.retentionFloorCursor,
        snapshotDigest: snapshot.snapshotDigest,
        provenance: snapshot.provenance,
      };
      if (!isValidOhlcvDurableMetadata(durableMetadata)) {
        throw new Error('Provider OHLCV snapshot lacks complete durable metadata; refusing to persist or acknowledge it.');
      }

      const seriesKey = getMarketSeriesIdentityKey(identity);
      const { database, save } = await this.getReadyDatabase();
      const existingResult = await database.query(
        'SELECT generation_id, high_water_cursor FROM ohlcv_series WHERE series_key = ? LIMIT 1',
        [seriesKey],
      );
      const existing = existingResult.values?.[0];
      if (existing && existing.generation_id === snapshot.generationId &&
          existing.high_water_cursor !== null && existing.high_water_cursor !== undefined) {
        if (!isSqliteCursor(existing.high_water_cursor) || !isSqliteCursor(snapshot.highWaterCursor)) {
          throw new Error('Provider OHLCV snapshot cursor is invalid.');
        }
        if (BigInt(snapshot.highWaterCursor) < BigInt(existing.high_water_cursor)) {
          throw new Error('Provider OHLCV snapshot high-water cursor regression was rejected.');
        }
      }

      const initialCursor = snapshot.highWaterCursor;
      const tasks: capTask[] = [
        {
          statement: `INSERT INTO ohlcv_series (
            series_key, identity_json, generation_id, high_water_cursor, last_event_cursor,
            retention_floor_cursor, snapshot_digest, provenance_json, updated_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(series_key) DO UPDATE SET
            identity_json = excluded.identity_json,
            generation_id = excluded.generation_id,
            high_water_cursor = excluded.high_water_cursor,
            last_event_cursor = excluded.last_event_cursor,
            retention_floor_cursor = excluded.retention_floor_cursor,
            snapshot_digest = excluded.snapshot_digest,
            provenance_json = excluded.provenance_json,
            updated_at_ms = excluded.updated_at_ms`,
          values: [
            seriesKey,
            JSON.stringify(identity),
            snapshot.generationId,
            initialCursor,
            initialCursor,
            snapshot.retentionFloorCursor,
            snapshot.snapshotDigest,
            JSON.stringify(snapshot.provenance),
            this.now(),
          ],
        },
        { statement: 'DELETE FROM ohlcv_bars WHERE series_key = ?', values: [seriesKey] },
        ...snapshot.bars.map((bar: OhlcvBarDto) => ({
          statement: `INSERT INTO ohlcv_bars (
            series_key, ts_start_ns, bar_json, sequence, is_final
          ) VALUES (?, ?, ?, ?, ?)`,
          values: [
            seriesKey,
            bar.tsStartNs,
            JSON.stringify(bar),
            bar.sequence,
            bar.completeness === 'complete' ? 1 : 0,
          ],
        })),
        ...trimTasks(seriesKey, this.maxBarsPerSeries),
      ];
      await database.executeTransaction(tasks);
      await save?.();
      return true;
    });
  }

  async persistUpdate(
    identity: MarketSeriesIdentity,
    event: OhlcvStreamUpdateMessage,
  ): Promise<boolean> {
    return this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      if (!event.provenance || !isValidOhlcvProvenance(event.provenance)) {
        throw new Error('Provider OHLCV update is missing valid provenance; refusing durable acknowledgement.');
      }
      if (event.provenance.mode !== 'provider') {
        throw new Error('Synthetic OHLCV updates are not eligible for durable market-data persistence.');
      }
      assertProvenanceMatchesIdentity(event.provenance, identity);
      if (!isSameMarketSeriesIdentity(event.series, identity)) {
        throw new Error('Provider OHLCV update does not match the requested canonical series.');
      }
      const cursor = event.cursor;
      const digest = event.digest;
      if (!event.generationId || !isSqliteCursor(cursor) ||
          cursor === '0' || !isOhlcvSha256(digest)) {
        throw new Error('Provider OHLCV update is missing valid generation, cursor, or digest metadata.');
      }
      const updateSnapshot: OhlcvSnapshotMessage = {
        type: 'market_data.ohlcv.snapshot',
        version: 1,
        state: 'ready',
        timestampUnit: 'nanoseconds',
        priceRepresentation: 'decimal-string',
        bars: [event.bar],
        detail: null,
      };
      toChartCandles(updateSnapshot, getProviderIdentity(identity));

      const seriesKey = getMarketSeriesIdentityKey(identity);
      const { database, save } = await this.getReadyDatabase();
      const rows = await database.query(
        'SELECT generation_id, high_water_cursor, last_event_cursor FROM ohlcv_series WHERE series_key = ? LIMIT 1',
        [seriesKey],
      );
      const current = rows.values?.[0];
      if (!current) throw new Error('Cannot persist a stream update before its verified snapshot is committed.');
      if (current.generation_id !== event.generationId) {
        throw new Error('Provider OHLCV update generation does not match the cached snapshot generation.');
      }
      const currentEventCursor = current.last_event_cursor ?? current.high_water_cursor;
      if (currentEventCursor !== null && currentEventCursor !== undefined) {
        if (!isSqliteCursor(currentEventCursor)) throw new Error('Cached OHLCV event cursor is invalid.');
        if (BigInt(cursor) <= BigInt(currentEventCursor)) return false;
      }

      const tasks: capTask[] = [
        {
          statement: `INSERT INTO ohlcv_bars (
            series_key, ts_start_ns, bar_json, sequence, is_final
          ) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(series_key, ts_start_ns) DO UPDATE SET
            bar_json = excluded.bar_json,
            sequence = excluded.sequence,
            is_final = excluded.is_final`,
          values: [
            seriesKey,
            event.bar.tsStartNs,
            JSON.stringify(event.bar),
            event.bar.sequence,
            event.isFinal ? 1 : 0,
          ],
        },
        {
          statement: `UPDATE ohlcv_series
            SET last_event_cursor = ?, provenance_json = ?, updated_at_ms = ?
            WHERE series_key = ? AND generation_id = ?`,
          values: [
            cursor,
            JSON.stringify(event.provenance),
            this.now(),
            seriesKey,
            event.generationId,
          ],
        },
        ...trimTasks(seriesKey, this.maxBarsPerSeries),
      ];
      await database.executeTransaction(tasks);
      await save?.();
      return true;
    });
  }

  async persistCommittedCursor(
    identity: MarketSeriesIdentity,
    generationId: string,
    cursor: string,
  ): Promise<boolean> {
    return this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(generationId) || !isSqliteCursor(cursor)) {
        throw new Error('Committed OHLCV cursor or generation is invalid.');
      }
      const seriesKey = getMarketSeriesIdentityKey(identity);
      const { database, save } = await this.getReadyDatabase();
      const result = await database.query(
        'SELECT generation_id, high_water_cursor FROM ohlcv_series WHERE series_key = ? LIMIT 1',
        [seriesKey],
      );
      const current = result.values?.[0];
      if (!current || current.generation_id !== generationId) {
        throw new Error('Committed OHLCV cursor generation does not match the persisted series.');
      }
      const previous = current.high_water_cursor;
      if (previous !== null && previous !== undefined) {
        if (!isSqliteCursor(previous)) throw new Error('Persisted committed OHLCV cursor is invalid.');
        if (BigInt(cursor) < BigInt(previous)) {
          throw new Error('Committed OHLCV cursor regression was rejected.');
        }
        if (BigInt(cursor) === BigInt(previous)) return false;
      }
      await database.executeTransaction([{
        statement: `UPDATE ohlcv_series
          SET high_water_cursor = ?, updated_at_ms = ?
          WHERE series_key = ? AND generation_id = ?`,
        values: [cursor, this.now(), seriesKey, generationId],
      }]);
      await save?.();
      return true;
    });
  }

  async loadSeries(identity: MarketSeriesIdentity): Promise<CachedOhlcvSeries | null> {
    return this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      const { database } = await this.getReadyDatabase();
      const seriesKey = getMarketSeriesIdentityKey(identity);
      const seriesResult = await database.query(
        `SELECT identity_json, high_water_cursor, provenance_json, updated_at_ms
         FROM ohlcv_series WHERE series_key = ? LIMIT 1`,
        [seriesKey],
      );
      const series = seriesResult.values?.[0];
      if (!series) return null;
      const storedIdentity = parseStoredJson<MarketSeriesIdentity>(series.identity_json, 'series identity');
      if (!isSameMarketSeriesIdentity(storedIdentity, identity)) {
        throw new Error('Stored OHLCV identity does not match the requested series key.');
      }
      const provenance = parseStoredJson<OhlcvProvenance>(series.provenance_json, 'provenance');
      if (!isValidOhlcvProvenance(provenance) || provenance.mode !== 'provider') {
        throw new Error('Stored OHLCV provenance is invalid or not provider-sourced.');
      }
      const barResult = await database.query(
        `SELECT bar_json FROM ohlcv_bars
         WHERE series_key = ?
         ORDER BY CAST(ts_start_ns AS INTEGER) ASC`,
        [seriesKey],
      );
      const bars = (barResult.values ?? []).map((row) =>
        parseStoredJson<OhlcvBarDto>(row.bar_json, 'bar payload'));
      if (bars.length === 0) return null;

      const cachedSnapshot = parseOhlcvSnapshot({
        type: 'market_data.ohlcv.snapshot',
        version: 1,
        state: 'degraded',
        timestampUnit: 'nanoseconds',
        priceRepresentation: 'decimal-string',
        bars,
        detail: 'Restored from local SQLite. This is cached data, not a live feed.',
        feedState: 'disconnected',
        count: bars.length,
        truncated: false,
        provenance: {
          ...provenance,
          dataStatus: 'stale',
          providerConnected: false,
        },
      });
      const candles = toChartCandles(cachedSnapshot, getProviderIdentity(identity));
      const highWaterCursor = isSqliteCursor(series.high_water_cursor)
        ? series.high_water_cursor
        : undefined;
      return {
        snapshot: cachedSnapshot,
        candles,
        highWaterCursor,
        updatedAtMs: Number(series.updated_at_ms) || 0,
      };
    });
  }

  async getHighWaterCursor(identity: MarketSeriesIdentity): Promise<string | undefined> {
    return this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      const { database } = await this.getReadyDatabase();
      const result = await database.query(
        'SELECT high_water_cursor FROM ohlcv_series WHERE series_key = ? LIMIT 1',
        [getMarketSeriesIdentityKey(identity)],
      );
      const cursor = result.values?.[0]?.high_water_cursor;
      return isSqliteCursor(cursor) ? cursor : undefined;
    });
  }

  async clearSeries(identity: MarketSeriesIdentity): Promise<void> {
    await this.exclusive(async () => {
      validateMarketSeriesIdentity(identity);
      const { database, save } = await this.getReadyDatabase();
      await database.executeTransaction([{
        statement: 'DELETE FROM ohlcv_series WHERE series_key = ?',
        values: [getMarketSeriesIdentityKey(identity)],
      }]);
      await save?.();
    });
  }

  /**
   * Remove only persisted market-data cache rows. The SQLite database,
   * schema, user_version, account state, and all server-side D1 data remain.
   * ON DELETE CASCADE removes dependent OHLCV bars for each cached series.
   */
  async clearAllCachedData(): Promise<{ seriesDeleted: number; barsDeleted: number }> {
    return this.exclusive(async () => {
      const { database, save } = await this.getReadyDatabase();
      const [seriesResult, barsResult] = await Promise.all([
        database.query('SELECT COUNT(*) AS count FROM ohlcv_series'),
        database.query('SELECT COUNT(*) AS count FROM ohlcv_bars'),
      ]);
      const seriesDeleted = Number(seriesResult.values?.[0]?.count ?? 0);
      const barsDeleted = Number(barsResult.values?.[0]?.count ?? 0);
      if (!Number.isSafeInteger(seriesDeleted) || seriesDeleted < 0 ||
          !Number.isSafeInteger(barsDeleted) || barsDeleted < 0) {
        throw new Error('SQLite cache counts are invalid; cache was not cleared.');
      }
      await database.executeTransaction([{
        statement: 'DELETE FROM ohlcv_series',
      }]);
      await save?.();
      return { seriesDeleted, barsDeleted };
    });
  }
}

export const sqliteOhlcvRepository = new SqliteOhlcvRepository();
