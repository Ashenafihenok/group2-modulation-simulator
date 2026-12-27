import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Play, RefreshCw } from 'lucide-react';
import {
  computeAchievableRate,
  computeAnnualSpectrumCharge,
  computeGeometry,
  computeSpectral,
  computeTheory,
  MODULATIONS,
  solveRequiredEbn0Db,
} from '../lib/modulations';
import {
  alignBitCount,
  computeAutoBitCount,
  SimulationResult,
  toValidationRow,
  ValidationRow,
} from '../lib/simulation';
import { simWorkerClient } from '../lib/workerClient';
import {
  csvEscape,
  dbToLinear,
  formatCompactBits,
  formatCount,
  formatSci,
  normalizeSeed,
} from '../lib/math';
import { ConstellationCanvas } from './ConstellationCanvas';
import { BerCurveChart, MeasuredPoint } from './BerCurveChart';
import { MetricCard } from './ui/MetricCard';

interface Group2MissionViewProps {
  defaultRbKbps: number;
  defaultAlpha: number;
  defaultSeedText: string;
}

const SWEEP_POINTS_DB = [0, 2, 4, 6, 8, 10, 12];
const VALIDATION_POINTS_DB = [0, 4, 8, 10, 12];
const BIT_PRESETS = [3e3, 3e4, 9e4, 3e5, 9e5, 3e6, 9e6, 1e7];

export const Group2MissionView: React.FC<Group2MissionViewProps> = ({
  defaultRbKbps,
  defaultAlpha,
  defaultSeedText,
}) => {
  // (a) Controls
  const [ebn0Db, setEbn0Db] = useState(6);
  const [numBitsInput, setNumBitsInput] = useState(3e5);
  const [seedText, setSeedText] = useState(defaultSeedText);
  const [rbKbps, setRbKbps] = useState(defaultRbKbps);
  const [alpha, setAlpha] = useState(defaultAlpha);

  // (b) Target BER
  const [targetBer, setTargetBer] = useState(1e-3);

  // (c) Same bandwidth & cost
  const [fixedBwKhz, setFixedBwKhz] = useState(300);
  const [pricePerKhzMonth, setPricePerKhzMonth] = useState(80);
  const [complexityBpsk, setComplexityBpsk] = useState(MODULATIONS.BPSK.defaultComplexity);
  const [complexity8Psk, setComplexity8Psk] = useState(MODULATIONS['8PSK'].defaultComplexity);

  // Simulation states
  const [pairResult, setPairResult] = useState<{ bpsk: SimulationResult; psk8: SimulationResult } | null>(null);
  const [runningPair, setRunningPair] = useState(false);

  const [sweepRows, setSweepRows] = useState<ValidationRow[]>([]);
  const [runningSweep, setRunningSweep] = useState(false);
  const [sweepProgress, setSweepProgress] = useState(0);
  const [sweepLabel, setSweepLabel] = useState('');

  const [valRows, setValRows] = useState<ValidationRow[]>([]);
  const [runningVal, setRunningVal] = useState(false);
  const [valProgress, setValProgress] = useState(0);
  const [valLabel, setValLabel] = useState('');

  // Ensure both BPSK and 8-PSK run with the exact same bit count rounded down to a multiple of 3
  const alignedBits = alignBitCount(numBitsInput, 3);
  const numericSeed = normalizeSeed(seedText);

  const autoRunDone = useRef(false);

  const handleRunPair = async (
    targetDb = ebn0Db,
    bits = alignedBits,
    seedVal = numericSeed
  ) => {
    setRunningPair(true);
    try {
      const [bpsk, psk8] = await simWorkerClient.runBatch([
        { modId: 'BPSK', ebn0Db: targetDb, numBits: bits, seed: seedVal, maxScatterPoints: 4000, traceCount: 0 },
        { modId: '8PSK', ebn0Db: targetDb, numBits: bits, seed: seedVal, maxScatterPoints: 4000, traceCount: 0 },
      ]);
      setPairResult({ bpsk, psk8 });
    } finally {
      setRunningPair(false);
    }
  };

  const handleRunSweep = async (seedVal = numericSeed) => {
    setRunningSweep(true);
    setSweepProgress(0);
    try {
      const plan: Array<{ modId: 'BPSK' | '8PSK'; db: number; numBits: number; capped: boolean }> = [];
      for (const modId of ['BPSK', '8PSK'] as const) {
        for (const db of SWEEP_POINTS_DB) {
          const auto = computeAutoBitCount(modId, db, 100, 3000, 1e7, 3);
          plan.push({ modId, db, numBits: auto.numBits, capped: auto.capped });
        }
      }
      const jobs = plan.map((p, idx) => ({
        modId: p.modId,
        ebn0Db: p.db,
        numBits: p.numBits,
        seed: seedVal + 100 + idx * 13,
        maxScatterPoints: 0,
        traceCount: 0,
      }));
      const results = await simWorkerClient.runBatch(jobs, (frac, label) => {
        setSweepProgress(frac);
        if (label) setSweepLabel(label);
      });
      setSweepRows(results.map((res, idx) => toValidationRow(res, plan[idx].capped)));
    } finally {
      setRunningSweep(false);
      setSweepLabel('');
    }
  };

  const handleRunValidation = async () => {
    setRunningVal(true);
    setValProgress(0);
    try {
      const plan: Array<{ modId: 'BPSK' | '8PSK'; db: number; numBits: number; capped: boolean }> = [];
      for (const modId of ['BPSK', '8PSK'] as const) {
        for (const db of VALIDATION_POINTS_DB) {
          const auto = computeAutoBitCount(modId, db, 100, 3000, 1e7, 3);
          plan.push({ modId, db, numBits: auto.numBits, capped: auto.capped });
        }
      }
      const jobs = plan.map((p, idx) => ({
        modId: p.modId,
        ebn0Db: p.db,
        numBits: p.numBits,
        seed: numericSeed + 500 + idx * 19,
        maxScatterPoints: 0,
        traceCount: 0,
      }));
      const results = await simWorkerClient.runBatch(jobs, (frac, label) => {
        setValProgress(frac);
        if (label) setValLabel(label);
      });
      setValRows(results.map((res, idx) => toValidationRow(res, plan[idx].capped)));
    } finally {
      setRunningVal(false);
      setValLabel('');
    }
  };

  // Initial live computation on first mount of the mission tab
  useEffect(() => {
    if (autoRunDone.current) return;
    autoRunDone.current = true;
    void handleRunPair(ebn0Db, alignedBits, numericSeed);
    void handleRunSweep(numericSeed);
  }, []);

  // (a) Theory & reliability ratio
  const bpskTheoryAtDb = useMemo(() => computeTheory('BPSK', ebn0Db), [ebn0Db]);
  const psk8TheoryAtDb = useMemo(() => computeTheory('8PSK', ebn0Db), [ebn0Db]);
  const bpskNeededN = useMemo(() => (bpskTheoryAtDb.pb > 0 ? Math.ceil(100 / bpskTheoryAtDb.pb) : Infinity), [bpskTheoryAtDb]);
  const psk8NeededN = useMemo(() => (psk8TheoryAtDb.pb > 0 ? Math.ceil(100 / psk8TheoryAtDb.pb) : Infinity), [psk8TheoryAtDb]);

  const reliabilityRatioInfo = useMemo(() => {
    if (pairResult && pairResult.bpsk.bitErrors > 0 && pairResult.psk8.bitErrors > 0) {
      return {
        ratio: pairResult.psk8.measuredBer / pairResult.bpsk.measuredBer,
        source: 'measured',
      };
    }
    return {
      ratio: bpskTheoryAtDb.pb > 0 ? psk8TheoryAtDb.pb / bpskTheoryAtDb.pb : Infinity,
      source: 'theory (BPSK had 0 measured errors or pending)',
    };
  }, [pairResult, bpskTheoryAtDb, psk8TheoryAtDb]);

  // (b) Target BER gap
  const reqBpskDb = useMemo(() => solveRequiredEbn0Db('BPSK', targetBer), [targetBer]);
  const req8PskDb = useMemo(() => solveRequiredEbn0Db('8PSK', targetBer), [targetBer]);
  const gapDb = req8PskDb - reqBpskDb;
  const gapLinear = dbToLinear(gapDb);

  const reqBpsk1e5 = useMemo(() => solveRequiredEbn0Db('BPSK', 1e-5), []);
  const req8Psk1e5 = useMemo(() => solveRequiredEbn0Db('8PSK', 1e-5), []);
  const gap1e5Db = req8Psk1e5 - reqBpsk1e5;
  const gap1e5Linear = dbToLinear(gap1e5Db);

  // (c) Spectrum, cost, energy
  const bpskSpectral = useMemo(() => computeSpectral('BPSK', rbKbps, alpha), [rbKbps, alpha]);
  const psk8Spectral = useMemo(() => computeSpectral('8PSK', rbKbps, alpha), [rbKbps, alpha]);
  const bpskSameBw = useMemo(() => computeAchievableRate('BPSK', fixedBwKhz, alpha), [fixedBwKhz, alpha]);
  const psk8SameBw = useMemo(() => computeAchievableRate('8PSK', fixedBwKhz, alpha), [fixedBwKhz, alpha]);
  const bpskAnnualCost = computeAnnualSpectrumCharge(bpskSpectral.bandwidthKhz, pricePerKhzMonth);
  const psk8AnnualCost = computeAnnualSpectrumCharge(psk8Spectral.bandwidthKhz, pricePerKhzMonth);

  // (d) Geometry computed directly from constellation points
  const bpskGeom = useMemo(() => computeGeometry('BPSK'), []);
  const psk8Geom = useMemo(() => computeGeometry('8PSK'), []);

  const sweepMeasuredPoints: MeasuredPoint[] = sweepRows.map((r) => ({
    modId: r.modId,
    ebn0Db: r.ebn0Db,
    ber: r.measuredBer,
    errors: r.bitErrors,
    numBits: r.numBits,
    capped: r.capped && r.bitErrors < 100,
    zeroErrors: r.zeroErrors,
    detectionLimit95: r.detectionLimit95,
  }));

  const handleExportGroupCsv = () => {
    if (valRows.length === 0) return;
    const header = [
      'modulation',
      'ebn0_db',
      'num_bits',
      'errors',
      'measured_ber',
      'theory_ber',
      'theory_label',
      'ratio_measured_to_theory',
      'capped',
      'within_2_over_sqrt_errors',
      'bound_half_width',
    ];
    const lines = [
      header.join(','),
      ...valRows.map((r) =>
        [
          r.modId,
          r.ebn0Db,
          r.numBits,
          r.bitErrors,
          r.zeroErrors ? `<${r.detectionLimit95.toExponential(3)}` : r.measuredBer.toExponential(6),
          r.theoryBer.toExponential(6),
          r.theoryBerLabel,
          r.ratio !== null ? r.ratio.toFixed(4) : '',
          r.capped ? 'yes' : 'no',
          r.withinTwoSigma === null ? 'n/a' : r.withinTwoSigma ? 'pass' : 'fail',
          r.boundHalfWidth !== null ? r.boundHalfWidth.toFixed(4) : '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `group2_bpsk_vs_8psk_validation.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // (f) Automatic dynamic conclusion
  const bpskBerDisplay = pairResult
    ? pairResult.bpsk.bitErrors === 0
      ? `< ${formatSci(pairResult.bpsk.detectionLimit95, 2)} (theory ${formatSci(pairResult.bpsk.theoryBer, 2)})`
      : formatSci(pairResult.bpsk.measuredBer, 3)
    : formatSci(bpskTheoryAtDb.pb, 3);
  const psk8BerDisplay = pairResult
    ? pairResult.psk8.bitErrors === 0
      ? `< ${formatSci(pairResult.psk8.detectionLimit95, 2)} (theory ${formatSci(pairResult.psk8.theoryBer, 2)})`
      : formatSci(pairResult.psk8.measuredBer, 3)
    : formatSci(psk8TheoryAtDb.pb, 3);

  return (
    <div className="flex flex-col gap-8">
      {/* Header Banner */}
      <div className="border-b border-slate-200 pb-4">
        <h2 className="text-xl font-semibold text-slate-900 tracking-tight">
          Group 2 Mission: BPSK vs 8-PSK — Energy and Reliability
        </h2>
        <p className="text-sm text-slate-600 mt-1 max-w-3xl">
          Live side-by-side comparison reusing the same seeded AWGN Monte Carlo core and theory solver. All metrics, ratios, gaps, and geometry values are computed dynamically.
        </p>
      </div>

      {/* (a) SAME Eb/N0 (reliability) */}
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              (a) Same Eb/N0 — Reliability Comparison
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Both schemes run the same Monte Carlo bit count N (rounded down to a multiple of 3 for 8-PSK) with identical seed and Eb/N0.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRunPair()}
            disabled={runningPair}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md cursor-pointer whitespace-nowrap"
          >
            {runningPair ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {runningPair ? 'Running pair...' : 'Run BPSK and 8-PSK'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="g2-ebn0" className="text-xs font-medium text-slate-700">Eb/N0 (dB)</label>
            <input
              id="g2-ebn0"
              type="number"
              min={-2}
              max={20}
              step={0.5}
              value={ebn0Db}
              onChange={(e) => setEbn0Db(Math.max(-2, Math.min(20, Number(e.target.value) || 0)))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="g2-bits" className="text-xs font-medium text-slate-700">N bits (mult. of 3)</label>
            <select
              id="g2-bits"
              value={BIT_PRESETS.includes(numBitsInput) ? numBitsInput : 'custom'}
              onChange={(e) => {
                if (e.target.value !== 'custom') setNumBitsInput(Number(e.target.value));
              }}
              className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            >
              {BIT_PRESETS.map((n) => (
                <option key={n} value={n}>
                  {formatCompactBits(alignBitCount(n, 3))} ({formatCount(alignBitCount(n, 3))})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="g2-seed" className="text-xs font-medium text-slate-700">Seed</label>
            <input
              id="g2-seed"
              type="text"
              value={seedText}
              onChange={(e) => setSeedText(e.target.value)}
              className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="g2-rb" className="text-xs font-medium text-slate-700">Rb (kb/s)</label>
            <input
              id="g2-rb"
              type="number"
              min={1}
              step={10}
              value={rbKbps}
              onChange={(e) => setRbKbps(Math.max(1, Number(e.target.value) || 1))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="g2-alpha" className="text-xs font-medium text-slate-700">Roll-off alpha</label>
            <input
              id="g2-alpha"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(Math.max(0, Math.min(1, Number(e.target.value) || 0)))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Results Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 font-medium">Modulation</th>
                <th className="px-3 py-2.5 font-medium text-right">k</th>
                <th className="px-3 py-2.5 font-medium text-right">Measured BER</th>
                <th className="px-3 py-2.5 font-medium text-right">Measured SER</th>
                <th className="px-3 py-2.5 font-medium text-right">Errors / N</th>
                <th className="px-3 py-2.5 font-medium text-right">Theory BER</th>
                <th className="px-3 py-2.5 font-medium text-right">Theory SER</th>
                <th className="px-3 py-2.5 font-medium text-right">Meas / Theory</th>
                <th className="px-3 py-2.5 font-medium text-right">N for ≥100 err</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(['bpsk', 'psk8'] as const).map((key) => {
                const modId = key === 'bpsk' ? 'BPSK' : '8PSK';
                const r = pairResult ? pairResult[key] : null;
                const theory = key === 'bpsk' ? bpskTheoryAtDb : psk8TheoryAtDb;
                const needed = key === 'bpsk' ? bpskNeededN : psk8NeededN;
                return (
                  <tr key={modId}>
                    <td className="px-3 py-2.5 font-sans font-semibold text-slate-900">
                      {MODULATIONS[modId].shortName}
                    </td>
                    <td className="px-3 py-2.5 text-right">{MODULATIONS[modId].k}</td>
                    <td className="px-3 py-2.5 text-right">
                      {r
                        ? r.bitErrors === 0
                          ? `BER < ${formatSci(r.detectionLimit95, 2)}`
                          : formatSci(r.measuredBer, 3)
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {r
                        ? r.symbolErrors === 0
                          ? `< ${formatSci(3 / r.numSymbols, 2)}`
                          : formatSci(r.measuredSer, 3)
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {r ? `${formatCount(r.bitErrors)} / ${formatCount(r.numBits)}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {formatSci(theory.pb, 3)}{' '}
                      <span className="font-sans text-[10px] text-slate-500">({theory.pbLabel})</span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{formatSci(theory.ps, 3)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {r && r.ratioBer !== null ? r.ratioBer.toFixed(3) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {Number.isFinite(needed) ? formatCompactBits(needed) : '∞'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Zero error notices */}
        {pairResult && (pairResult.bpsk.bitErrors === 0 || pairResult.psk8.bitErrors === 0) ? (
          <div className="bg-amber-50 border border-amber-300 rounded-md px-4 py-2.5 text-xs text-amber-900">
            {pairResult.bpsk.bitErrors === 0
              ? `BPSK: 0 errors observed — BER < 3/N (${formatSci(pairResult.bpsk.detectionLimit95, 2)}), not proof that BER = 0. `
              : ''}
            {pairResult.psk8.bitErrors === 0
              ? `8-PSK: 0 errors observed — BER < 3/N (${formatSci(pairResult.psk8.detectionLimit95, 2)}), not proof that BER = 0.`
              : ''}
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <MetricCard
            label="Reliability Ratio: BER(8-PSK) / BER(BPSK)"
            value={Number.isFinite(reliabilityRatioInfo.ratio) ? `${reliabilityRatioInfo.ratio.toFixed(2)}×` : '—'}
            note={`Source: ${reliabilityRatioInfo.source}`}
            tone="accent"
          />
          <MetricCard
            label="Aligned Bit Count (N)"
            value={formatCount(alignedBits)}
            unit="bits"
            note={`${formatCount(alignedBits)} BPSK syms · ${formatCount(alignedBits / 3)} 8-PSK syms`}
          />
          <MetricCard
            label="Active Operating Point"
            value={`${ebn0Db.toFixed(1)}`}
            unit="dB Eb/N0"
            note={`Seed: ${numericSeed} · Gray mapping: YES`}
          />
        </div>
      </section>

      {/* (b) SAME TARGET BER (energy) */}
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex-1 min-w-[260px] max-w-2xl">
            <h3 className="text-base font-semibold text-slate-900">
              (b) Same Target BER — Energy Penalty &amp; Sweep Curve
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Bisection on the theory formulas finds the required Eb/N0 for BPSK and 8-PSK at the target BER. Overlaid Monte Carlo points run at 0, 2, 4, 6, 8, 10, and 12 dB (auto-N for ~100 errors, capped at 1e7).
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap shrink-0">
            <div className="flex items-center gap-2">
              <label htmlFor="g2-target-ber" className="text-xs font-medium text-slate-700 whitespace-nowrap">
                Target BER
              </label>
              <select
                id="g2-target-ber"
                value={targetBer}
                onChange={(e) => setTargetBer(Number(e.target.value))}
                className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
              >
                <option value={1e-2}>1e-2</option>
                <option value={1e-3}>1e-3</option>
                <option value={1e-4}>1e-4</option>
                <option value={1e-5}>1e-5</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleRunSweep()}
              disabled={runningSweep}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md cursor-pointer whitespace-nowrap"
            >
              {runningSweep ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {runningSweep ? `Sweep (${Math.round(sweepProgress * 100)}%)` : 'Re-run MC Sweep'}
            </button>
          </div>
        </div>

        {runningSweep && sweepLabel ? (
          <div className="flex flex-col gap-1">
            <div className="w-full h-1.5 bg-slate-100 rounded overflow-hidden">
              <div className="h-full bg-blue-700 transition-all duration-150" style={{ width: `${Math.max(4, Math.round(sweepProgress * 100))}%` }} />
            </div>
            <span className="text-[11px] font-mono text-slate-500">{sweepLabel}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <MetricCard
            label={`BPSK Req. Eb/N0 (${targetBer.toExponential(0)})`}
            value={reqBpskDb.toFixed(2)}
            unit="dB"
            note="Exact formula (bisection)"
          />
          <MetricCard
            label={`8-PSK Req. Eb/N0 (${targetBer.toExponential(0)})`}
            value={req8PskDb.toFixed(2)}
            unit="dB"
            note="Approximation (bisection)"
            tone="warning"
          />
          <MetricCard
            label={`Energy Gap at ${targetBer.toExponential(0)}`}
            value={`+${gapDb.toFixed(2)}`}
            unit="dB"
            note={`8-PSK needs ${gapLinear.toFixed(2)} times the energy per bit`}
            tone="danger"
          />
          <MetricCard
            label="Reference Gap at 1e-5"
            value={`+${gap1e5Db.toFixed(2)}`}
            unit="dB"
            note={`${gap1e5Linear.toFixed(2)}× energy (${reqBpsk1e5.toFixed(2)} vs ${req8Psk1e5.toFixed(2)} dB)`}
          />
        </div>

        <BerCurveChart
          modIds={['BPSK', '8PSK']}
          measuredPoints={sweepMeasuredPoints}
          minDb={0}
          maxDb={16}
          minExp={-6}
          maxExp={0}
          targetBerLine={targetBer}
          verticalMarkers={[
            { ebn0Db: reqBpskDb, label: `BPSK ${reqBpskDb.toFixed(2)} dB`, color: MODULATIONS.BPSK.color },
            { ebn0Db: req8PskDb, label: `8-PSK ${req8PskDb.toFixed(2)} dB`, color: MODULATIONS['8PSK'].color },
          ]}
          gapLabel={`+${gapDb.toFixed(2)} dB`}
          title="BPSK vs 8-PSK — Theory Curves, Target BER Gap, and Auto-N Sweep"
          height={350}
        />
      </section>

      {/* (c) SAME BIT RATE AND SAME BANDWIDTH */}
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              (c) Same Bit Rate and Same Bandwidth — Spectrum, Cost, and Energy
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Idealized root-raised-cosine model with roll-off alpha = {alpha.toFixed(2)}.
            </p>
          </div>
          <div className="flex items-start gap-4 flex-wrap">
            <div className="flex flex-col gap-1">
              <label htmlFor="g2-fixed-bw" className="text-[11px] font-medium text-slate-700">
                Same Bandwidth B (kHz)
              </label>
              <input
                id="g2-fixed-bw"
                type="number"
                min={10}
                step={10}
                value={fixedBwKhz}
                onChange={(e) => setFixedBwKhz(Math.max(1, Number(e.target.value) || 1))}
                className="w-28 px-2.5 py-1 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="g2-price" className="text-[11px] font-medium text-slate-700">
                Price (ETB/kHz/month)
              </label>
              <input
                id="g2-price"
                type="number"
                min={0}
                step={5}
                value={pricePerKhzMonth}
                onChange={(e) => setPricePerKhzMonth(Math.max(0, Number(e.target.value) || 0))}
                className="w-28 px-2.5 py-1 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
              />
              <span className="text-[10px] font-medium text-amber-800">
                ILLUSTRATIVE ASSUMPTION, not a real tariff
              </span>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 font-medium">Metric</th>
                <th className="px-3 py-2.5 font-medium text-right">BPSK (k=1)</th>
                <th className="px-3 py-2.5 font-medium text-right">8-PSK (k=3)</th>
                <th className="px-3 py-2.5 font-medium text-right">Ratio / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">Same Rb = {rbKbps} kb/s → Rs (kbaud)</td>
                <td className="px-3 py-2 text-right">{bpskSpectral.rsKbaud.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">{psk8Spectral.rsKbaud.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">1 : {(psk8Spectral.rsKbaud / bpskSpectral.rsKbaud).toFixed(2)}</td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">Same Rb → Bandwidth B (kHz)</td>
                <td className="px-3 py-2 text-right">{bpskSpectral.bandwidthKhz.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">{psk8Spectral.bandwidthKhz.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">
                  BPSK/8-PSK = {(bpskSpectral.bandwidthKhz / psk8Spectral.bandwidthKhz).toFixed(2)}×
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">Spectral efficiency eta (b/s/Hz)</td>
                <td className="px-3 py-2 text-right">{bpskSpectral.etaBpsHz.toFixed(3)}</td>
                <td className="px-3 py-2 text-right">{psk8Spectral.etaBpsHz.toFixed(3)}</td>
                <td className="px-3 py-2 text-right">{(psk8Spectral.etaBpsHz / bpskSpectral.etaBpsHz).toFixed(2)}× gain</td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">Same B = {fixedBwKhz} kHz → Achievable Rb (kb/s)</td>
                <td className="px-3 py-2 text-right">{bpskSameBw.rbKbps.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">{psk8SameBw.rbKbps.toFixed(2)}</td>
                <td className="px-3 py-2 text-right">8-PSK/BPSK = {(psk8SameBw.rbKbps / bpskSameBw.rbKbps).toFixed(2)}×</td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">Annual spectrum charge (ETB/yr, same Rb)</td>
                <td className="px-3 py-2 text-right">{formatCount(bpskAnnualCost)}</td>
                <td className="px-3 py-2 text-right">{formatCount(psk8AnnualCost)}</td>
                <td className="px-3 py-2 text-right font-sans text-amber-800">
                  Save {formatCount(bpskAnnualCost - psk8AnnualCost)} ETB/yr (illustrative)
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">
                  Relative Tx power (same BER = {targetBer.toExponential(0)}, same Rb)
                </td>
                <td className="px-3 py-2 text-right">1.00×</td>
                <td className="px-3 py-2 text-right font-semibold text-red-700">{gapLinear.toFixed(2)}×</td>
                <td className="px-3 py-2 text-right">+{gapDb.toFixed(2)} dB</td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-sans text-slate-700">
                  Hardware complexity (1–5)
                  <span className="ml-1.5 text-[10px] text-slate-500">reasoned estimate, not an AWGN output</span>
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min={1}
                    max={5}
                    aria-label="Hardware complexity for BPSK"
                    value={complexityBpsk}
                    onChange={(e) => setComplexityBpsk(Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1))))}
                    className="w-14 px-1.5 py-0.5 text-center bg-slate-50 border border-slate-300 rounded"
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <input
                    type="number"
                    min={1}
                    max={5}
                    aria-label="Hardware complexity for 8-PSK"
                    value={complexity8Psk}
                    onChange={(e) => setComplexity8Psk(Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1))))}
                    className="w-14 px-1.5 py-0.5 text-center bg-slate-50 border border-slate-300 rounded"
                  />
                </td>
                <td className="px-3 py-2 text-right font-sans text-slate-500">Editable estimate</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* (d) GEOMETRY AND DETECTION */}
      <section className="flex flex-col gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            (d) Geometry and Detection at Same Eb/N0 = {ebn0Db.toFixed(1)} dB
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Minimum distance d_min, normalized energy metric d_min²/Eb, and decision-region half-angle computed directly from the normalized constellation coordinates (Es = 1).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <ConstellationCanvas
              modId="BPSK"
              title="BPSK Clean & Decision Regions"
              subtitle={`d_min = ${bpskGeom.dMin.toFixed(4)} · half-angle = ${bpskGeom.halfAngleDeg?.toFixed(1)}°`}
              showRegions
              showLabels
              showAngleGuide
              height={265}
              testId="g2-bpsk-clean"
            />
            <ConstellationCanvas
              modId="BPSK"
              title={`BPSK Noisy (${ebn0Db.toFixed(1)} dB)`}
              subtitle={pairResult ? `sigma = ${pairResult.bpsk.sigma.toFixed(3)}` : 'Pending'}
              scatterPoints={pairResult?.bpsk.scatterPoints}
              showRegions
              showLabels
              height={265}
              testId="g2-bpsk-noisy"
            />
          </div>
          <div className="flex flex-col gap-3">
            <ConstellationCanvas
              modId="8PSK"
              title="8-PSK Clean & Decision Regions"
              subtitle={`d_min = ${psk8Geom.dMin.toFixed(4)} · half-angle = ${psk8Geom.halfAngleDeg?.toFixed(1)}°`}
              showRegions
              showLabels
              showAngleGuide
              height={265}
              testId="g2-8psk-clean"
            />
            <ConstellationCanvas
              modId="8PSK"
              title={`8-PSK Noisy (${ebn0Db.toFixed(1)} dB)`}
              subtitle={pairResult ? `sigma = ${pairResult.psk8.sigma.toFixed(3)}` : 'Pending'}
              scatterPoints={pairResult?.psk8.scatterPoints}
              showRegions
              showLabels
              height={265}
              testId="g2-8psk-noisy"
            />
          </div>
        </div>

        <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Scheme</th>
                <th className="px-4 py-2.5 font-medium text-right">Es</th>
                <th className="px-4 py-2.5 font-medium text-right">Eb = Es/k</th>
                <th className="px-4 py-2.5 font-medium text-right">d_min</th>
                <th className="px-4 py-2.5 font-medium text-right">d_min² / Eb</th>
                <th className="px-4 py-2.5 font-medium text-right">Half-angle</th>
                <th className="px-4 py-2.5 font-medium text-right">Loss vs BPSK (dB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-2 font-sans font-semibold text-slate-900">BPSK</td>
                <td className="px-4 py-2 text-right">{bpskGeom.es.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{bpskGeom.eb.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{bpskGeom.dMin.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{bpskGeom.dMinSqOverEb.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{bpskGeom.halfAngleDeg?.toFixed(1)}°</td>
                <td className="px-4 py-2 text-right">0.00 dB</td>
              </tr>
              <tr>
                <td className="px-4 py-2 font-sans font-semibold text-slate-900">8-PSK</td>
                <td className="px-4 py-2 text-right">{psk8Geom.es.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{psk8Geom.eb.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{psk8Geom.dMin.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{psk8Geom.dMinSqOverEb.toFixed(4)}</td>
                <td className="px-4 py-2 text-right">{psk8Geom.halfAngleDeg?.toFixed(1)}°</td>
                <td className="px-4 py-2 text-right">
                  {Math.abs(10 * Math.log10(psk8Geom.dMinSqOverEb / bpskGeom.dMinSqOverEb)).toFixed(2)} dB (asymptotic)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* (e) GROUP VALIDATION */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              (e) Group Validation (0, 4, 8, 10, 12 dB)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Verifies whether measured BER falls within ±2/√errors of the theory curve for both BPSK and 8-PSK.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportGroupCsv}
              disabled={valRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleRunValidation()}
              disabled={runningVal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md cursor-pointer whitespace-nowrap"
            >
              {runningVal ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {runningVal ? `Validating (${Math.round(valProgress * 100)}%)` : 'Run group validation'}
            </button>
          </div>
        </div>
        {runningVal && valLabel ? (
          <div className="px-5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs font-mono text-slate-600">
            <span>{valLabel}</span>
            <span>{Math.round(valProgress * 100)}%</span>
          </div>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Scheme</th>
                <th className="px-4 py-2.5 font-medium text-right">Eb/N0 (dB)</th>
                <th className="px-4 py-2.5 font-medium text-right">N (bits)</th>
                <th className="px-4 py-2.5 font-medium text-right">Errors</th>
                <th className="px-4 py-2.5 font-medium text-right">Measured BER</th>
                <th className="px-4 py-2.5 font-medium text-right">Theory BER</th>
                <th className="px-4 py-2.5 font-medium text-right">Ratio</th>
                <th className="px-4 py-2.5 font-medium">Within ±2/√errors?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {valRows.length > 0 ? (
                valRows.map((r) => (
                  <tr key={`${r.modId}-${r.ebn0Db}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-sans font-medium text-slate-900">
                      {MODULATIONS[r.modId].shortName}
                    </td>
                    <td className="px-4 py-2 text-right">{r.ebn0Db}</td>
                    <td className="px-4 py-2 text-right">
                      {formatCompactBits(r.numBits)}
                      {r.capped ? <span className="ml-1 text-[10px] text-amber-700 font-sans">(cap)</span> : null}
                    </td>
                    <td className="px-4 py-2 text-right">{formatCount(r.bitErrors)}</td>
                    <td className="px-4 py-2 text-right">
                      {r.zeroErrors ? `< ${formatSci(r.detectionLimit95, 2)}` : formatSci(r.measuredBer, 3)}
                    </td>
                    <td className="px-4 py-2 text-right">{formatSci(r.theoryBer, 3)}</td>
                    <td className="px-4 py-2 text-right">{r.ratio !== null ? r.ratio.toFixed(3) : '—'}</td>
                    <td className="px-4 py-2 font-sans">
                      {r.zeroErrors ? (
                        <span className="text-amber-800">Zero errors (&lt; 3/N)</span>
                      ) : r.withinTwoSigma ? (
                        <span className="font-medium text-emerald-700">
                          Yes (±{((r.boundHalfWidth ?? 0) * 100).toFixed(1)}%)
                        </span>
                      ) : (
                        <span className="font-medium text-red-700">
                          No (±{((r.boundHalfWidth ?? 0) * 100).toFixed(1)}%)
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500 font-sans">
                    Click Run group validation to test both BPSK and 8-PSK at 0, 4, 8, 10, and 12 dB.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* (f) AUTOMATIC CONCLUSION BOX */}
      <section className="bg-slate-900 text-slate-100 rounded-md p-6 flex flex-col gap-4">
        <h3 className="text-base font-semibold text-white">
          (f) Automatic Conclusion — Live Findings
        </h3>
        <p className="text-sm text-slate-200 leading-relaxed max-w-4xl">
          Moving from BPSK to Gray-coded 8-PSK yields a <strong>{(psk8Spectral.etaBpsHz / bpskSpectral.etaBpsHz).toFixed(1)}× spectral-efficiency gain</strong>{' '}
          ({bpskSpectral.etaBpsHz.toFixed(2)} to {psk8Spectral.etaBpsHz.toFixed(2)} b/s/Hz at alpha = {alpha.toFixed(2)}), cutting required bandwidth from{' '}
          {bpskSpectral.bandwidthKhz.toFixed(1)} kHz to {psk8Spectral.bandwidthKhz.toFixed(1)} kHz at {rbKbps} kb/s.
          That bandwidth saving carries an energy penalty: at a target BER of {targetBer.toExponential(0)}, 8-PSK requires{' '}
          <strong>+{gapDb.toFixed(2)} dB</strong> more Eb/N0 ({req8PskDb.toFixed(2)} dB vs {reqBpskDb.toFixed(2)} dB for BPSK), or{' '}
          <strong>{gapLinear.toFixed(2)}× the energy per bit</strong> (at 1e-5 the gap widens to +{gap1e5Db.toFixed(2)} dB / {gap1e5Linear.toFixed(2)}×).
          At the chosen operating point of {ebn0Db.toFixed(1)} dB Eb/N0, BPSK achieves BER = {bpskBerDisplay} while 8-PSK achieves BER = {psk8BerDisplay}.
          The better choice depends on whether bandwidth or energy is scarce.
        </p>
        <div className="border-t border-slate-700 pt-3 flex flex-col gap-1">
          <div className="text-xs font-medium text-slate-300">Modeling Assumptions</div>
          <ul className="text-xs text-slate-400 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 list-disc list-inside">
            <li>AWGN channel only (no fading or interference)</li>
            <li>Coherent detection with perfect phase and timing</li>
            <li>No channel coding (uncoded raw bit errors)</li>
            <li>Idealized root-raised-cosine bandwidth model</li>
            <li>8-PSK theory curve is an approximation</li>
            <li>Spectrum pricing is illustrative, not a real tariff</li>
          </ul>
        </div>
      </section>
    </div>
  );
};
