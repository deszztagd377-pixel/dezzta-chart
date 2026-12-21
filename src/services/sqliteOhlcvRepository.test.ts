import { beforeAll, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import type { OhlcvSnapshotMessage, OhlcvBarDto } from '../types/ohlcv';
import type { OhlcvProvenance } from '../types/marketDataProtocol';
import type { OhlcvStreamUpdateMessage } from './ohlcvStreamProtocol';
import {
  SqliteOhlcvRepository,
  type OhlcvSqliteDatabase,
  type OhlcvSqliteDatabaseProvider,
} from './sqliteOhlcvRepository';

const identity = {
  provider: 'databento',
  seriesType: 'contract' as const,
  dataset: 'GLBX.MDP3',
  publisherId: 1,
  instrumentId: 123,
  rawSymbol: 'ESZ6',
  timeframe: '1s' as const,
};

const provenance: OhlcvProvenance = {
  mode: 'provider',
  dataStatus: 'live',
  provider: 'databento',
  dataset: 'GLBX.MDP3',
  asOfNs: '1793577600999000000',
  providerConnected: true,
};

let SQL: Awaited<ReturnType<typeof initSqlJs>>;

beforeAll(async () => {
  SQL = await initSqlJs({
    locateFile: () => new URL('../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url).pathname,
  });
});

function makeBar(sequence: number, close: string): OhlcvBarDto {
  const timestamp = 1_793_577_600_000_000_000n + BigInt(sequence - 7) * 1_000_000_000n;
  return {
    dataset: identity.dataset,
    provider: identity.provider,
    publisherId: identity.publisherId,
    instrumentId: identity.instrumentId,
    rawSymbol: identity.rawSymbol,
    seriesType: identity.seriesType,
    timeframe: identity.timeframe,
    tsStartNs: timestamp.toString(),
    open: '6000.125',
    high: '6002.000',
    low: '5999.875',
    close,
    volume: '12',
    tsEventNs: (timestamp + 999_000_000n).toString(),
    tsReceivedNs: (timestamp + 1_000_000_000n).toString(),
    sequence,
    sequenceOrigin: 'local',
    origin: 'provider',
    completeness: 'complete',
  };
}

function makeSnapshot(bars: OhlcvBarDto[] = [makeBar(7, '6000.750')]): OhlcvSnapshotMessage {
  return {
    type: 'market_data.ohlcv.snapshot',
    version: 1,
    state: 'ready',
    feedState: 'live',
    timestampUnit: 'nanoseconds',
    priceRepresentation: 'decimal-string',
    count: bars.length,
    truncated: false,
    bars,
    detail: null,
    generationId: 'stream-a',
    highWaterCursor: '10',
    retentionFloorCursor: '1',
    snapshotDigest: 'a'.repeat(64),
    provenance,
  };
}

function makeUpdate(overrides: Partial<OhlcvStreamUpdateMessage> = {}): OhlcvStreamUpdateMessage {
  const bar = makeBar(8, '6001.000');
  return {
    type: 'market_data.ohlcv.update',
    version: 1,
    streamId: 'stream-a',
    eventId: 'event-11',
    sequence: 8,
    emittedAtNs: bar.tsReceivedNs,
    operation: 'upsert',
    isFinal: true,
    series: identity,
    bar,
    generationId: 'stream-a',
    cursor: '11',
    digest: 'b'.repeat(64),
    provenance,
    ...overrides,
  };
}

function createRepository(maxBars = 5, existingDatabase?: InstanceType<typeof SQL.Database>) {
  const database = existingDatabase ?? new SQL.Database();
  database.run('PRAGMA foreign_keys = ON;');
  const provider: OhlcvSqliteDatabaseProvider = async () => {
    const adapter: OhlcvSqliteDatabase = {
      query: async (statement, values = []) => {
        const prepared = database.prepare(statement);
        if (values.length) prepared.bind(values);
        const rows: Array<Record<string, unknown>> = [];
        while (prepared.step()) rows.push(prepared.getAsObject() as Record<string, unknown>);
        prepared.free();
        return { values: rows };
      },
      executeTransaction: async (tasks) => {
        database.run('BEGIN IMMEDIATE');
        try {
          for (const task of tasks) {
            database.run(task.statement, task.values as unknown[] | undefined);
          }
          database.run('COMMIT');
        } catch (error) {
          database.run('ROLLBACK');
          throw error;
        }
      },
    };
    return { database: adapter };
  };
  return {
    repository: new SqliteOhlcvRepository(provider, maxBars, () => 1_800_000_000_000),
    database,
  };
}

describe('SQLite OHLCV repository', () => {
  it('creates a real SQLite schema and preserves exact provider decimal and nanosecond values', async () => {
    const { repository, database } = createRepository();
    await repository.initialize();
    expect(await repository.persistSnapshot(identity, makeSnapshot())).toBe(true);

    const cached = await repository.loadSeries(identity);
    expect(cached).not.toBeNull();
    expect(cached?.snapshot.provenance?.dataStatus).toBe('stale');
    expect(cached?.snapshot.bars[0].open).toBe('6000.125');
    expect(cached?.snapshot.bars[0].tsStartNs).toBe('1793577600000000000');
    expect(cached?.highWaterCursor).toBe('10');
    expect(cached?.candles).toHaveLength(1);
    expect(database.exec('PRAGMA user_version')[0].values[0][0]).toBe(2);
  });

  it('migrates an existing schema v1 database without dropping stored rows', async () => {
    const database = new SQL.Database();
    database.run('PRAGMA foreign_keys = ON;');
    database.run(`CREATE TABLE ohlcv_series (
      series_key TEXT PRIMARY KEY NOT NULL,
      identity_json TEXT NOT NULL,
      generation_id TEXT,
      high_water_cursor TEXT,
      retention_floor_cursor TEXT,
      snapshot_digest TEXT,
      provenance_json TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL
    )`);
    database.run(`CREATE TABLE ohlcv_bars (
      series_key TEXT NOT NULL,
      ts_start_ns TEXT NOT NULL,
      bar_json TEXT NOT NULL,
      sequence INTEGER NOT NULL CHECK(sequence >= 0),
      is_final INTEGER NOT NULL CHECK(is_final IN (0, 1)),
      PRIMARY KEY(series_key, ts_start_ns),
      FOREIGN KEY(series_key) REFERENCES ohlcv_series(series_key) ON DELETE CASCADE
    )`);
    database.run('PRAGMA user_version = 1');
    const { repository } = createRepository(5, database);
    await repository.initialize();
    expect(database.exec('PRAGMA user_version')[0].values[0][0]).toBe(2);
    const columns = database.exec('PRAGMA table_info(ohlcv_series)')[0].values.map((row) => row[1]);
    expect(columns).toContain('last_event_cursor');
  });

  it('persists provider events before ACK and advances the resume cursor only after committed receipt', async () => {
    const { repository } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    expect(await repository.persistUpdate(identity, makeUpdate())).toBe(true);

    const beforeAck = await repository.loadSeries(identity);
    expect(beforeAck?.highWaterCursor).toBe('10');
    expect(beforeAck?.snapshot.bars).toHaveLength(2);
    expect(beforeAck?.snapshot.bars[1].close).toBe('6001.000');

    expect(await repository.persistCommittedCursor(identity, 'stream-a', '9007199254740993123')).toBe(true);
    const afterAck = await repository.loadSeries(identity);
    expect(afterAck?.highWaterCursor).toBe('9007199254740993123');
    expect(afterAck?.snapshot.provenance?.providerConnected).toBe(false);
  });

  it('ignores duplicate or older durable event cursors without rewriting bars', async () => {
    const { repository } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    expect(await repository.persistUpdate(identity, makeUpdate())).toBe(true);
    expect(await repository.persistUpdate(identity, makeUpdate())).toBe(false);
    expect((await repository.loadSeries(identity))?.snapshot.bars).toHaveLength(2);
  });

  it('rejects committed cursor and snapshot high-water regressions', async () => {
    const { repository } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    await repository.persistCommittedCursor(identity, 'stream-a', '20');
    await expect(repository.persistCommittedCursor(identity, 'stream-a', '19'))
      .rejects.toThrow(/regression/);
    const regressedSnapshot = { ...makeSnapshot(), highWaterCursor: '15' };
    await expect(repository.persistSnapshot(identity, regressedSnapshot))
      .rejects.toThrow(/high-water cursor regression/);
  });

  it('rejects generation mismatches and updates received before a snapshot', async () => {
    const { repository } = createRepository();
    await expect(repository.persistUpdate(identity, makeUpdate())).rejects.toThrow(/before its verified snapshot/);
    await repository.persistSnapshot(identity, makeSnapshot());
    await expect(repository.persistUpdate(identity, makeUpdate({ generationId: 'stream-b' })))
      .rejects.toThrow(/generation/);
  });

  it('retains only the newest configured bar window atomically', async () => {
    const { repository } = createRepository(2);
    await repository.persistSnapshot(identity, makeSnapshot([
      makeBar(7, '6000.750'),
      makeBar(8, '6001.000'),
      makeBar(9, '6001.250'),
    ]));
    expect((await repository.loadSeries(identity))?.snapshot.bars.map((bar) => bar.sequence)).toEqual([8, 9]);
  });

  it('never stores synthetic-only OHLCV in the provider cache', async () => {
    const { repository } = createRepository();
    const synthetic = makeSnapshot();
    synthetic.provenance = {
      mode: 'synthetic',
      dataStatus: 'synthetic_only',
      provider: null,
      dataset: null,
      asOfNs: null,
      providerConnected: false,
    };
    expect(await repository.persistSnapshot(identity, synthetic)).toBe(false);
    expect(await repository.loadSeries(identity)).toBeNull();
  });

  it('clears a series and its dependent bars through the foreign-key cascade', async () => {
    const { repository } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    await repository.clearSeries(identity);
    expect(await repository.loadSeries(identity)).toBeNull();
    expect(await repository.getHighWaterCursor(identity)).toBeUndefined();
  });

  it('clears every persisted cache row while preserving the SQLite database and schema', async () => {
    const { repository, database } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    const cleared = await repository.clearAllCachedData();

    expect(cleared).toEqual({ seriesDeleted: 1, barsDeleted: 1 });
    expect(await repository.loadSeries(identity)).toBeNull();
    expect(database.exec('PRAGMA user_version')[0].values[0][0]).toBe(2);
    expect(database.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('ohlcv_series', 'ohlcv_bars') ORDER BY name")[0].values)
      .toEqual([['ohlcv_bars'], ['ohlcv_series']]);
  });

  it('restores the committed series after repository reinitialization against the same SQLite file', async () => {
    const { repository, database } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    await repository.persistUpdate(identity, makeUpdate());
    await repository.persistCommittedCursor(identity, 'stream-a', '11');

    const reopened = createRepository(5, database).repository;
    await reopened.initialize();
    const restored = await reopened.loadSeries(identity);
    expect(restored?.snapshot.bars.map((bar) => bar.close)).toEqual(['6000.750', '6001.000']);
    expect(restored?.highWaterCursor).toBe('11');
    expect(restored?.snapshot.provenance?.dataStatus).toBe('stale');
    expect(restored?.snapshot.provenance?.providerConnected).toBe(false);
  });

  it('rolls back a failed snapshot replacement without destroying the previous committed series', async () => {
    const { repository, database } = createRepository();
    await repository.persistSnapshot(identity, makeSnapshot());
    const firstBar = makeBar(8, '6001.000');
    const duplicateTimestampBars = [
      firstBar,
      { ...makeBar(9, '6001.250'), tsStartNs: firstBar.tsStartNs },
    ];
    await expect(repository.persistSnapshot(identity, makeSnapshot(duplicateTimestampBars)))
      .rejects.toThrow();

    const restored = await repository.loadSeries(identity);
    expect(restored?.snapshot.bars).toHaveLength(1);
    expect(restored?.snapshot.bars[0].close).toBe('6000.750');
    expect(database.exec('SELECT COUNT(*) FROM ohlcv_series')[0].values[0][0]).toBe(1);
    expect(database.exec('SELECT COUNT(*) FROM ohlcv_bars')[0].values[0][0]).toBe(1);
  });

});
