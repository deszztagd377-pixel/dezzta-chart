import React, { useMemo, useState } from "react";
import { useGlpeAnalysis } from "../glpe/useGlpeAnalysis";
import type { GlpeMode, GlpeTarget } from "../glpe/glpeEngine";
import type { SpotInstrument } from "../services/spotMarketDataClient";
import type { BiquoteInstrument, BiquoteQuoteEvent } from "../services/biquoteQuoteClient";
import { buildSourceInstrumentCalibrationRegistry, type MarketCalibrationRegistry } from "../glpe/universalMarketCalibration";
import { glpeSourceFromBiquoteQuote } from "../glpe/glpeEngine";
import "./GlpeAnalysisPanel.css";

interface Props {
  instrument: SpotInstrument | null;
  biquoteInstrument?: BiquoteInstrument | null;
  biquoteQuote?: BiquoteQuoteEvent | null;
  calibrationRegistry?: MarketCalibrationRegistry;
}

const MODES: ReadonlyArray<{ value: GlpeMode; label: string; description: string }> = [
  { value: "GLOBAL_MODE", label: "GLOBAL", description: "Konfirmasi lintas provider global pada instrumen yang sama." },
  { value: "INDONESIA_MODE", label: "INDONESIA", description: "Sumber crypto lokal Indonesia saja." },
  { value: "PRECISION_MODE_ENTRY_FOR_INDONESIA", label: "PRECISION ENTRY", description: "Konfirmasi global + satu venue lokal yang dipilih." },
];

const INDONESIAN_VENUES = [
  { value: "binance", label: "Binance" },
  { value: "indodax", label: "Indodax" },
  { value: "floq", label: "FLOQ" },
  { value: "pluang", label: "Pluang" },
] as const;

function readableReason(reason: string): string {
  return reason.replace(/_/g, " ");
}

export default function GlpeAnalysisPanel({ instrument, biquoteInstrument = null, biquoteQuote = null, calibrationRegistry }: Props) {
  const [mode, setMode] = useState<GlpeMode>("GLOBAL_MODE");
  const [selectedVenue, setSelectedVenue] = useState<string>("binance");
  const instrumentCalibrationRegistry = useMemo<MarketCalibrationRegistry>(() => {
    if (!instrument?.calibrationProfile) return {};
    return buildSourceInstrumentCalibrationRegistry([{
      identity: {
        assetClass: "crypto",
        provider: "binance_spot",
        instrumentId: instrument.canonicalInstrumentId,
      },
      profile: instrument.calibrationProfile,
    }]);
  }, [instrument?.canonicalInstrumentId, instrument?.calibrationProfile]);
  const effectiveCalibrationRegistry = useMemo<MarketCalibrationRegistry>(() => ({
    assetClasses: { ...instrumentCalibrationRegistry.assetClasses, ...calibrationRegistry?.assetClasses },
    providers: { ...instrumentCalibrationRegistry.providers, ...calibrationRegistry?.providers },
    exchanges: { ...instrumentCalibrationRegistry.exchanges, ...calibrationRegistry?.exchanges },
    brokers: { ...instrumentCalibrationRegistry.brokers, ...calibrationRegistry?.brokers },
    instruments: { ...instrumentCalibrationRegistry.instruments, ...calibrationRegistry?.instruments },
    sourceInstruments: { ...instrumentCalibrationRegistry.sourceInstruments, ...calibrationRegistry?.sourceInstruments },
  }), [instrumentCalibrationRegistry, calibrationRegistry]);
  const target = useMemo<GlpeTarget | null>(() => biquoteInstrument ? ({
    canonicalInstrumentId: biquoteInstrument.canonicalInstrumentId,
    symbol: biquoteInstrument.symbol,
    assetClass: "fx",
    marketType: "spot",
    selectedVenue: biquoteInstrument.venue,
  }) : instrument ? ({
    canonicalInstrumentId: instrument.canonicalInstrumentId,
    symbol: instrument.rawSymbol,
    assetClass: "crypto",
    marketType: "spot",
    selectedVenue,
  }) : null, [biquoteInstrument, instrument, selectedVenue]);

  const { analysis, sourceRevision, indicatorCapabilities } = useGlpeAnalysis(
    target?.canonicalInstrumentId ?? null,
    {
      mode,
      target,
      additionalSources: biquoteQuote && biquoteInstrument &&
        biquoteQuote.canonicalInstrumentId === biquoteInstrument.canonicalInstrumentId &&
        biquoteQuote.venue === biquoteInstrument.venue
        ? [glpeSourceFromBiquoteQuote(biquoteQuote, "global")]
        : [],
      calibrationRegistry: effectiveCalibrationRegistry,
    },
  );

  const sourceRows = analysis?.components.E.sources ?? [];
  const spreadRows = analysis?.components.D.spreads ?? [];
  const nativeInputCount = indicatorCapabilities.filter(item => item.hasNativeInputs).length;
  const implementedCount = indicatorCapabilities.filter(item =>
    item.calculationStatus === "NATIVE" || item.calculationStatus === "DERIVED",
  ).length;
  const selectedMode = MODES.find(item => item.value === mode) ?? MODES[0];

  return (
    <section className="glpe-panel" aria-label="GLPE Global-to-Local Precision Entry">
      <header className="glpe-panel__header">
        <div>
          <span className="glpe-panel__eyebrow">MPOFAE × GLPE</span>
          <h3>Global-to-Local Precision Entry</h3>
          <p>{selectedMode.description}</p>
        </div>
        <span className="glpe-panel__tag">READ ONLY</span>
      </header>

      <div className="glpe-panel__modes" role="group" aria-label="GLPE analysis mode">
        {MODES.map(item => (
          <button
            type="button"
            key={item.value}
            className={mode === item.value ? "is-active" : ""}
            aria-pressed={mode === item.value}
            onClick={() => setMode(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA" && !biquoteInstrument && (
        <label className="glpe-panel__venue">
          <span>Venue lokal target</span>
          <select value={selectedVenue} onChange={event => setSelectedVenue(event.target.value)}>
            {INDONESIAN_VENUES.map(venue => (
              <option key={venue.value} value={venue.value}>{venue.label}</option>
            ))}
          </select>
        </label>
      )}

      <div className="glpe-panel__decision" aria-live="polite">
        <div className="glpe-panel__decision-main">
          <span>GLPE BIAS</span>
          <strong className={analysis?.decision.bias === "WAIT" || !analysis ? "is-wait" : "is-directional"}>
            {analysis?.decision.bias ?? "WAIT"}
          </strong>
          <small>{biquoteInstrument ? `${biquoteInstrument.symbol} · FX · BIQUOTE indicative` : instrument ? instrument.rawSymbol : "Pilih instrumen crypto Spot atau aktifkan pasangan FX BIQUOTE."}</small>
        </div>
        <div className="glpe-panel__decision-meta">
          <span>HEURISTIC SCORE</span>
          <strong>{analysis ? Math.round(analysis.decision.confidenceScore * 100) : 0}/100</strong>
          <small>Bukan probabilitas atau jaminan hasil.</small>
        </div>
      </div>

      <div className="glpe-panel__integrity">
        <div><span>Target</span><strong>{target ? "Canonical identity valid" : "Belum dipilih"}</strong></div>
        <div><span>Source revision</span><strong>{sourceRevision}</strong></div>
        <div><span>Matching source</span><strong>{sourceRows.length}</strong></div>
        <div><span>Indicator algorithms</span><strong>{implementedCount}/25 mapped as implemented</strong></div>
      </div>

      <div className="glpe-panel__reason">
        <strong>{analysis ? readableReason(analysis.decision.reason) : "no target instrument selected"}</strong>
        <p>
          {biquoteInstrument
            ? "BIQUOTE hanya memasok indicative bid/ask untuk normalisasi spread. Quote ini bukan transaksi, bukan depth, dan tidak dihitung sebagai directional confirmation."
            : mode === "INDONESIA_MODE"
            ? "Mode Indonesia hanya menerima scope indonesia_local. Adapter venue lokal belum memasok event ke MPOFAE; hasil tetap WAIT sampai data aktual tersedia."
            : mode === "PRECISION_MODE_ENTRY_FOR_INDONESIA"
              ? "Precision Entry memerlukan sumber global dan event dari venue lokal terpilih. Pemilihan venue tidak mengaktifkan feed dan tidak membuat data."
              : "Global Mode hanya menghitung event aktual yang tersimpan untuk canonical instrument ini. Tidak ada event yang disimulasikan."}
        </p>
      </div>

      <div className="glpe-panel__sources">
        <strong>Provider evidence</strong>
        {sourceRows.length === 0 ? (
          <p>Belum ada event MPOFAE yang cocok untuk instrumen ini.</p>
        ) : (
          <ul>
            {sourceRows.map((source, index) => (
              <li key={source.provider + "|" + source.venue + "|" + index}>
                <span>{source.provider} · {source.venue}</span>
                <span>{source.state.toUpperCase()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="glpe-panel__spreads">
        <strong>Normalized spread evidence</strong>
        {spreadRows.length === 0 ? (
          <p>No fresh, scope-eligible bid/ask spread is available.</p>
        ) : (
          <ul>
            {spreadRows.map((spread, index) => (
              <li key={spread.provider + "|" + spread.venue + "|" + index}>
                <span>{spread.provider} · {spread.venue}{spread.provider === "biquote" ? " · INDICATIVE ONLY" : ""}</span>
                <span>{spread.spreadBps.toFixed(2)} bps · {(spread.calibrationStatus ?? "unverified").toUpperCase()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="glpe-panel__capabilities">
        <summary>25 indikator · {nativeInputCount} memiliki pemetaan input native untuk {target?.assetClass === "fx" ? "FX" : "Crypto"}</summary>
        <ol>
          {indicatorCapabilities.map(item => (
            <li key={item.id}>
              <span><b>{item.id}.</b> {item.name}</span>
              <small>
                {item.hasNativeInputs ? item.availableProviders.join(", ") : "No mapped provider"}
                {" · "}
                {item.calculationStatus}
              </small>
            </li>
          ))}
        </ol>
      </details>

      <footer className="glpe-panel__footer">
        Capability mapping bukan bukti feed aktif, algoritma selesai, hak redistribusi, atau kesiapan produksi.
      </footer>
    </section>
  );
}
