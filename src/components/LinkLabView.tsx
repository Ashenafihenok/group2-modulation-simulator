import React, { useMemo, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import {
  ALL_MODULATION_IDS,
  computeSpectral,
  MODULATIONS,
  ModulationId,
} from '../lib/modulations';
import { alignBitCount, SimulationResult } from '../lib/simulation';
import { formatCompactBits, formatCount, formatSci } from '../lib/math';
import { ConstellationCanvas } from './ConstellationCanvas';
import { BerCurveChart, MeasuredPoint } from './BerCurveChart';
import { MetricCard } from './ui/MetricCard';

interface LinkLabViewProps {
  modId: ModulationId;
  onModIdChange: (id: ModulationId) => void;
  ebn0Db: number;
  onEbn0DbChange: (db: number) => void;
  numBitsInput: number;
  onNumBitsInputChange: (n: number) => void;
  rbKbps: number;
  onRbKbpsChange: (rb: number) => void;
  alpha: number;
  onAlphaChange: (a: number) => void;
  seedText: string;
  onSeedTextChange: (s: string) => void;
  result: SimulationResult | null;
  running: boolean;
  progress: number;
  onRun: () => void;
}

const BIT_PRESETS = [1e3, 1e4, 1e5, 5e5, 1e6, 5e6, 1e7];

export const LinkLabView: React.FC<LinkLabViewProps> = ({
  modId,
  onModIdChange,
  ebn0Db,
  onEbn0DbChange,
  numBitsInput,
  onNumBitsInputChange,
  rbKbps,
  onRbKbpsChange,
  alpha,
  onAlphaChange,
  seedText,
  onSeedTextChange,
  result,
  running,
  progress,
  onRun,
}) => {
  const [curveMetric, setCurveMetric] = useState<'pb' | 'ps'>('pb');
  const [showRegions, setShowRegions] = useState(true);
  const spec = MODULATIONS[modId];
  const alignedBits = alignBitCount(numBitsInput, spec.k);
  const spectral = useMemo(() => computeSpectral(modId, rbKbps, alpha), [modId, rbKbps, alpha]);

  const measuredPoints: MeasuredPoint[] = useMemo(() => {
    if (!result) return [];
    const val = curveMetric === 'pb' ? result.measuredBer : result.measuredSer;
    const errs = curveMetric === 'pb' ? result.bitErrors : result.symbolErrors;
    const denom = curveMetric === 'pb' ? result.numBits : result.numSymbols;
    return [
      {
        modId: result.modId,
        ebn0Db: result.ebn0Db,
        ber: val,
        errors: errs,
        numBits: denom,
        zeroErrors: errs === 0,
        detectionLimit95: 3 / denom,
        capped: errs > 0 && errs < 100,
      },
    ];
  }, [result, curveMetric]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-6 items-start">
      {/* Left Control Column */}
      <aside className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-5 lg:sticky lg:top-20">
        <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
          <h2 className="text-sm font-semibold text-slate-900">Link Parameters</h2>
          <span className="text-[11px] font-mono text-slate-500">Gray mapping: YES</span>
        </div>

        {/* Modulation */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="lab-modulation" className="text-xs font-medium text-slate-700">
            Modulation scheme
          </label>
          <select
            id="lab-modulation"
            value={modId}
            onChange={(e) => onModIdChange(e.target.value as ModulationId)}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
          >
            {ALL_MODULATION_IDS.map((id) => (
              <option key={id} value={id}>
                {MODULATIONS[id].shortName} — M={MODULATIONS[id].m}, k={MODULATIONS[id].k}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500">
            {spec.realOnly ? 'Real-axis PAM (noise added on I axis only).' : 'Complex I/Q constellation normalized to Es = 1.'}
          </p>
        </div>

        {/* Eb/N0 */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="lab-ebn0" className="text-xs font-medium text-slate-700">
              Eb/N0 (dB)
            </label>
            <input
              id="lab-ebn0-num"
              type="number"
              min={-2}
              max={20}
              step={0.5}
              value={ebn0Db}
              aria-label="Eb/N0 value in dB"
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onEbn0DbChange(Math.max(-2, Math.min(20, v)));
              }}
              className="w-20 px-2 py-1 text-right font-mono tabular-nums text-xs bg-slate-50 border border-slate-300 rounded text-slate-900"
            />
          </div>
          <input
            id="lab-ebn0"
            type="range"
            min={-2}
            max={20}
            step={0.5}
            value={ebn0Db}
            onChange={(e) => onEbn0DbChange(Number(e.target.value))}
            className="w-full cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-400">
            <span>-2 dB</span>
            <span>9 dB</span>
            <span>20 dB</span>
          </div>
        </div>

        {/* Number of bits */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="lab-numbits" className="text-xs font-medium text-slate-700">
              Transmitted bits (N)
            </label>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {formatCount(alignedBits)}
            </span>
          </div>
          <select
            id="lab-numbits"
            value={BIT_PRESETS.includes(numBitsInput) ? numBitsInput : 'custom'}
            onChange={(e) => {
              if (e.target.value !== 'custom') {
                onNumBitsInputChange(Number(e.target.value));
              }
            }}
            className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md text-slate-900"
          >
            {BIT_PRESETS.map((n) => (
              <option key={n} value={n}>
                {formatCompactBits(n)} ({formatCount(alignBitCount(n, spec.k))} aligned)
              </option>
            ))}
            {!BIT_PRESETS.includes(numBitsInput) ? (
              <option value="custom">{formatCount(alignedBits)} (custom)</option>
            ) : null}
          </select>
          <p className="text-[11px] text-slate-500">
            Rounded down to a multiple of k = {spec.k} ({formatCount(alignedBits / spec.k)} symbols).
          </p>
        </div>

        {/* Bit rate Rb & roll-off alpha */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="lab-rb" className="text-xs font-medium text-slate-700">
              Bit rate Rb (kb/s)
            </label>
            <input
              id="lab-rb"
              type="number"
              min={1}
              max={100000}
              step={10}
              value={rbKbps}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) onRbKbpsChange(v);
              }}
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md text-slate-900"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="lab-alpha" className="text-xs font-medium text-slate-700">
              Roll-off alpha
            </label>
            <input
              id="lab-alpha"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onAlphaChange(Math.max(0, Math.min(1, v)));
              }}
              className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md text-slate-900"
            />
          </div>
        </div>

        {/* Seed */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="lab-seed" className="text-xs font-medium text-slate-700">
            PRNG seed (reproducible)
          </label>
          <input
            id="lab-seed"
            type="text"
            value={seedText}
            onChange={(e) => onSeedTextChange(e.target.value)}
            placeholder="e.g. 2026"
            className="w-full px-3 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md text-slate-900"
          />
        </div>

        {/* Decision region toggle */}
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showRegions}
            onChange={(e) => setShowRegions(e.target.checked)}
            className="rounded border-slate-300 text-blue-700"
          />
          Show decision regions on constellations
        </label>

        {/* Run button */}
        <button
          type="button"
          onClick={onRun}
          disabled={running}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          {running ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              Running ({Math.round(progress * 100)}%)
            </>
          ) : (
            <>
              <Play className="w-4 h-4" />
              Run Simulation
            </>
          )}
        </button>

        {running ? (
          <div className="w-full h-1.5 bg-slate-100 rounded overflow-hidden">
            <div
              className="h-full bg-blue-700 transition-all duration-150"
              style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
            />
          </div>
        ) : null}

        <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-3 leading-relaxed">
          Idealized root-raised-cosine model. Real Monte Carlo executes off the main thread using Box-Muller Gaussian noise and minimum Euclidean distance detection.
        </p>
      </aside>

      {/* Main Viewport */}
      <div className="flex flex-col gap-6 min-w-0">
        {/* Zero-error banner when errors === 0 */}
        {result && result.zeroErrorNotice ? (
          <div className="bg-amber-50 border border-amber-300 rounded-md px-4 py-3 text-sm text-amber-900 flex flex-wrap items-baseline justify-between gap-2">
            <span>
              <strong>0 bit errors observed:</strong> BER &lt; 3/N ({formatSci(result.detectionLimit95, 3)}), not proof that BER = 0.
            </span>
            <span className="text-xs font-mono text-amber-800">
              Theory BER = {formatSci(result.theoryBer, 3)} ({result.theoryBerLabel})
            </span>
          </div>
        ) : null}

        {/* KPI Metric Strip */}
        <section aria-label="Simulation summary metrics" className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <MetricCard
            label="Measured BER"
            value={
              result
                ? result.bitErrors === 0
                  ? `< ${formatSci(result.detectionLimit95, 2)}`
                  : formatSci(result.measuredBer, 3)
                : '—'
            }
            note={
              result
                ? `Theory: ${formatSci(result.theoryBer, 3)} (${result.theoryBerLabel})`
                : 'Run simulation'
            }
            tone={result && result.bitErrors === 0 ? 'warning' : 'accent'}
          />
          <MetricCard
            label="Measured SER"
            value={
              result
                ? result.symbolErrors === 0
                  ? `< ${formatSci(3 / result.numSymbols, 2)}`
                  : formatSci(result.measuredSer, 3)
                : '—'
            }
            note={
              result
                ? `Theory: ${formatSci(result.theorySer, 3)} (${result.theorySerLabel})`
                : 'Run simulation'
            }
          />
          <MetricCard
            label="Bit Errors / N"
            value={result ? `${formatCount(result.bitErrors)} / ${formatCompactBits(result.numBits)}` : '—'}
            note={
              result
                ? `95% limit 3/N = ${formatSci(result.detectionLimit95, 2)}${result.ratioBer !== null ? ` · Ratio ${result.ratioBer.toFixed(2)}` : ''}`
                : '—'
            }
          />
          <MetricCard
            label="Spectral Efficiency (eta)"
            value={spectral.etaBpsHz.toFixed(3)}
            unit="b/s/Hz"
            note={`Rs = ${spectral.rsKbaud.toFixed(1)} kbaud · B = ${spectral.bandwidthKhz.toFixed(1)} kHz`}
          />
        </section>

        {/* Constellation Pair */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ConstellationCanvas
            modId={modId}
            title={`Clean Constellation: ${spec.shortName}`}
            subtitle={`M=${spec.m} · k=${spec.k} · Es=1`}
            showRegions={showRegions}
            showLabels
            height={295}
            testId="clean-constellation-canvas"
          />
          <ConstellationCanvas
            modId={modId}
            title={`Noisy Received (${result ? `${result.ebn0Db.toFixed(1)} dB` : `${ebn0Db.toFixed(1)} dB`})`}
            subtitle={
              result
                ? `sigma=${result.sigma.toFixed(3)} · ${result.scatterPoints.length} pts`
                : 'Pending run'
            }
            scatterPoints={result?.scatterPoints}
            showRegions={showRegions}
            showLabels
            height={295}
            testId="noisy-constellation-canvas"
          />
        </section>

        {/* Theory & Measured BER / SER Curve */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-xs text-slate-600">
              Solid curves indicate <strong>exact</strong> closed-form expressions; dashed curves indicate <strong>approximations</strong>.
            </p>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md" role="tablist" aria-label="Error rate metric">
              <button
                type="button"
                role="tab"
                aria-selected={curveMetric === 'pb'}
                onClick={() => setCurveMetric('pb')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  curveMetric === 'pb' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                BER curves
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={curveMetric === 'ps'}
                onClick={() => setCurveMetric('ps')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  curveMetric === 'ps' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                SER curves
              </button>
            </div>
          </div>
          <BerCurveChart
            modIds={ALL_MODULATION_IDS}
            measuredPoints={measuredPoints}
            minDb={0}
            maxDb={16}
            minExp={-6}
            maxExp={0}
            showMetric={curveMetric}
            highlightModId={modId}
            title={`${curveMetric === 'pb' ? 'BER' : 'SER'} vs Eb/N0 — All Modulations (log-y, 0 to 16 dB)`}
          />
        </section>

        {/* Bottom Details Grid: Symbol Map & First 20 Trace */}
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {/* Bit-to-Symbol Map Table */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-baseline justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-slate-900">
                Bit-to-Symbol Map ({spec.shortName})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">Gray mapping: YES · Es = 1</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-medium">Idx</th>
                    <th className="px-3 py-2 font-medium">Bits</th>
                    <th className="px-3 py-2 font-medium text-right">I</th>
                    <th className="px-3 py-2 font-medium text-right">Q</th>
                    <th className="px-3 py-2 font-medium text-right">|s|</th>
                    <th className="px-3 py-2 font-medium text-right">Angle (°)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {spec.points.map((pt) => (
                    <tr key={pt.index} className="hover:bg-slate-50/70">
                      <td className="px-3 py-1.5 text-slate-500">{pt.index}</td>
                      <td className="px-3 py-1.5 font-semibold text-slate-900">{pt.bits}</td>
                      <td className="px-3 py-1.5 text-right text-slate-700">{pt.i.toFixed(4)}</td>
                      <td className="px-3 py-1.5 text-right text-slate-700">{pt.q.toFixed(4)}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600">{pt.amplitude.toFixed(4)}</td>
                      <td className="px-3 py-1.5 text-right text-slate-600">{pt.phaseDeg.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600 font-mono space-y-0.5">
              <div>BER formula ({spec.theoryBerLabel}): {spec.berFormulaNote}</div>
              <div>SER formula ({spec.theorySerLabel}): {spec.serFormulaNote}</div>
            </div>
          </div>

          {/* First 20 Transmitted vs Detected Symbols */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-baseline justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-slate-900">
                First 20 Transmitted vs Detected Symbols
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                {result ? `Seed: ${result.seed}` : 'Awaiting run'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Tx Bits</th>
                    <th className="px-3 py-2 font-medium text-right">Rx (I, Q)</th>
                    <th className="px-3 py-2 font-medium">Det Bits</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result && result.traceRows.length > 0 ? (
                    result.traceRows.map((row) => (
                      <tr
                        key={row.seq}
                        className={row.symbolError ? 'bg-red-50/70' : 'hover:bg-slate-50/70'}
                      >
                        <td className="px-3 py-1.5 text-slate-500">{row.seq}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">{row.txBits}</td>
                        <td className="px-3 py-1.5 text-right text-slate-600">
                          ({row.rxI.toFixed(2)}, {row.rxQ.toFixed(2)})
                        </td>
                        <td className={`px-3 py-1.5 font-medium ${row.symbolError ? 'text-red-700' : 'text-slate-900'}`}>
                          {row.detBits}
                        </td>
                        <td className="px-3 py-1.5">
                          {row.symbolError ? (
                            <span className="font-semibold text-red-700">
                              Error ({row.bitErrors}b)
                            </span>
                          ) : (
                            <span className="text-emerald-700">OK</span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500 font-sans">
                        Click Run Simulation to inspect the first 20 symbol transmissions.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
