import React, { useMemo, useState } from 'react';
import { Compass, Play, RefreshCw } from 'lucide-react';
import {
  ALL_MODULATION_IDS,
  computeAchievableRate,
  computeAnnualSpectrumCharge,
  computeSpectral,
  computeTheory,
  DEFAULT_SCENARIOS,
  evaluateScenario,
  MODULATIONS,
  ModulationId,
  ScenarioInput,
  solveRequiredEbn0Db,
} from '../lib/modulations';
import { dbToLinear, formatCount, formatSci } from '../lib/math';
import { SimulationResult } from '../lib/simulation';
import { simWorkerClient } from '../lib/workerClient';
import { BerCurveChart } from './BerCurveChart';

interface CompareCostViewProps {
  defaultRbKbps: number;
  defaultAlpha: number;
  seed: number;
}

export const CompareCostView: React.FC<CompareCostViewProps> = ({
  defaultRbKbps,
  defaultAlpha,
  seed,
}) => {
  // Shared comparison inputs
  const [fixedEbn0Db, setFixedEbn0Db] = useState(8);
  const [fixedBwKhz, setFixedBwKhz] = useState(200);
  const [targetBer, setTargetBer] = useState(1e-3);
  const [targetRbKbps, setTargetRbKbps] = useState(defaultRbKbps);
  const [alpha, setAlpha] = useState(defaultAlpha);
  const [pricePerKhzMonth, setPricePerKhzMonth] = useState(80);
  const [simBits, setSimBits] = useState(1e5);

  const [complexity, setComplexity] = useState<Record<ModulationId, number>>(() => ({
    BPSK: MODULATIONS.BPSK.defaultComplexity,
    QPSK: MODULATIONS.QPSK.defaultComplexity,
    '8PSK': MODULATIONS['8PSK'].defaultComplexity,
    '16QAM': MODULATIONS['16QAM'].defaultComplexity,
    '4PAM': MODULATIONS['4PAM'].defaultComplexity,
  }));

  const [simResults, setSimResults] = useState<Partial<Record<ModulationId, SimulationResult>>>({});
  const [runningAll, setRunningAll] = useState(false);

  // Scenario advisor state
  const [scenarios, setScenarios] = useState<ScenarioInput[]>(DEFAULT_SCENARIOS);
  const [activeScenarioId, setActiveScenarioId] = useState<ScenarioInput['id']>('rural');
  const [advisorApplied, setAdvisorApplied] = useState(true);

  const handleRunAll = async () => {
    setRunningAll(true);
    try {
      const jobs = ALL_MODULATION_IDS.map((modId) => ({
        modId,
        ebn0Db: fixedEbn0Db,
        numBits: simBits,
        seed,
        maxScatterPoints: 0,
        traceCount: 0,
      }));
      const results = await simWorkerClient.runBatch(jobs);
      const map: Partial<Record<ModulationId, SimulationResult>> = {};
      for (const r of results) {
        map[r.modId] = r;
      }
      setSimResults(map);
    } finally {
      setRunningAll(false);
    }
  };

  const bpskReqDb = useMemo(() => solveRequiredEbn0Db('BPSK', targetBer), [targetBer]);

  const comparisonRows = useMemo(() => {
    return ALL_MODULATION_IDS.map((modId) => {
      const spec = MODULATIONS[modId];
      const theory = computeTheory(modId, fixedEbn0Db);
      const spectral = computeSpectral(modId, targetRbKbps, alpha);
      const fixedBwRate = computeAchievableRate(modId, fixedBwKhz, alpha);
      const reqDb = solveRequiredEbn0Db(modId, targetBer);
      const gapDb = reqDb - bpskReqDb;
      const linearRatio = dbToLinear(gapDb);
      const annualCost = computeAnnualSpectrumCharge(spectral.bandwidthKhz, pricePerKhzMonth);
      return {
        modId,
        spec,
        theory,
        spectral,
        fixedBwRate,
        reqDb,
        gapDb,
        linearRatio,
        annualCost,
        measured: simResults[modId] ?? null,
      };
    });
  }, [fixedEbn0Db, targetRbKbps, alpha, fixedBwKhz, targetBer, bpskReqDb, pricePerKhzMonth, simResults]);

  const activeScenario = scenarios.find((s) => s.id === activeScenarioId) ?? scenarios[0];
  const recommendation = useMemo(() => evaluateScenario(activeScenario), [activeScenario]);

  const updateScenario = (field: keyof ScenarioInput, val: number) => {
    setScenarios((prev) =>
      prev.map((sc) => (sc.id === activeScenarioId ? { ...sc, [field]: val } : sc))
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Shared Controls Strip */}
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              All-Modulation Comparison Parameters
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare BPSK, QPSK, 8-PSK, 16-QAM, and 4-PAM across fixed energy, fixed bandwidth, and fixed target BER.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunAll}
            disabled={runningAll}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            {runningAll ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {runningAll ? 'Running all schemes...' : 'Run All Monte Carlo'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-ebn0" className="text-xs font-medium text-slate-700">
              Fixed Eb/N0 (dB)
            </label>
            <input
              id="cmp-ebn0"
              type="number"
              min={-2}
              max={20}
              step={0.5}
              value={fixedEbn0Db}
              onChange={(e) => setFixedEbn0Db(Math.max(-2, Math.min(20, Number(e.target.value) || 0)))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-bw" className="text-xs font-medium text-slate-700">
              Fixed B (kHz)
            </label>
            <input
              id="cmp-bw"
              type="number"
              min={10}
              max={10000}
              step={10}
              value={fixedBwKhz}
              onChange={(e) => setFixedBwKhz(Math.max(1, Number(e.target.value) || 1))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-target-ber" className="text-xs font-medium text-slate-700">
              Target BER
            </label>
            <select
              id="cmp-target-ber"
              value={targetBer}
              onChange={(e) => setTargetBer(Number(e.target.value))}
              className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            >
              <option value={1e-2}>1e-2</option>
              <option value={1e-3}>1e-3</option>
              <option value={1e-4}>1e-4</option>
              <option value={1e-5}>1e-5</option>
              <option value={1e-6}>1e-6</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-rb" className="text-xs font-medium text-slate-700">
              Target Rb (kb/s)
            </label>
            <input
              id="cmp-rb"
              type="number"
              min={1}
              max={100000}
              step={10}
              value={targetRbKbps}
              onChange={(e) => setTargetRbKbps(Math.max(1, Number(e.target.value) || 1))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-alpha" className="text-xs font-medium text-slate-700">
              Roll-off alpha
            </label>
            <input
              id="cmp-alpha"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(Math.max(0, Math.min(1, Number(e.target.value) || 0)))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-bits" className="text-xs font-medium text-slate-700">
              MC bits per scheme
            </label>
            <select
              id="cmp-bits"
              value={simBits}
              onChange={(e) => setSimBits(Number(e.target.value))}
              className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            >
              <option value={1e4}>1e4</option>
              <option value={1e5}>1e5</option>
              <option value={5e5}>5e5</option>
              <option value={1e6}>1e6</option>
            </select>
          </div>
        </div>
      </section>

      {/* Mode (i): Same Eb/N0 */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-slate-900">
            (i) Same Eb/N0 = {fixedEbn0Db.toFixed(1)} dB
          </h3>
          <p className="text-xs text-slate-600">
            Eb/N0 and target bit rate Rb ({targetRbKbps} kb/s) are held fixed while BER and required RRC bandwidth change with modulation order.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Modulation</th>
                <th className="px-4 py-2.5 font-medium text-right">k</th>
                <th className="px-4 py-2.5 font-medium text-right">Measured BER</th>
                <th className="px-4 py-2.5 font-medium text-right">Theory BER</th>
                <th className="px-4 py-2.5 font-medium">Formula Type</th>
                <th className="px-4 py-2.5 font-medium text-right">Rs (kbaud)</th>
                <th className="px-4 py-2.5 font-medium text-right">B (kHz)</th>
                <th className="px-4 py-2.5 font-medium text-right">eta (b/s/Hz)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparisonRows.map((row) => (
                <tr key={row.modId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-sans font-medium text-slate-900">{row.spec.shortName}</td>
                  <td className="px-4 py-2.5 text-right">{row.spec.k}</td>
                  <td className="px-4 py-2.5 text-right">
                    {row.measured
                      ? row.measured.bitErrors === 0
                        ? `< ${formatSci(row.measured.detectionLimit95, 2)}`
                        : formatSci(row.measured.measuredBer, 3)
                      : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">{formatSci(row.theory.pb, 3)}</td>
                  <td className="px-4 py-2.5 font-sans text-slate-500">{row.theory.pbLabel}</td>
                  <td className="px-4 py-2.5 text-right">{row.spectral.rsKbaud.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right">{row.spectral.bandwidthKhz.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right">{row.spectral.etaBpsHz.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mode (ii): Same Bandwidth */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-slate-900">
            (ii) Same Bandwidth B = {fixedBwKhz.toFixed(1)} kHz (at Eb/N0 = {fixedEbn0Db.toFixed(1)} dB)
          </h3>
          <p className="text-xs text-slate-600">
            Channel bandwidth B, roll-off alpha ({alpha.toFixed(2)}), and Eb/N0 are held fixed (so Rs = B/(1+alpha) is constant), while achievable bit rate Rb = k·Rs and BER change.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Modulation</th>
                <th className="px-4 py-2.5 font-medium text-right">k</th>
                <th className="px-4 py-2.5 font-medium text-right">Rs (kbaud)</th>
                <th className="px-4 py-2.5 font-medium text-right">Achievable Rb (kb/s)</th>
                <th className="px-4 py-2.5 font-medium text-right">Rate vs BPSK</th>
                <th className="px-4 py-2.5 font-medium text-right">eta (b/s/Hz)</th>
                <th className="px-4 py-2.5 font-medium text-right">Theory BER</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparisonRows.map((row) => (
                <tr key={row.modId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-sans font-medium text-slate-900">{row.spec.shortName}</td>
                  <td className="px-4 py-2.5 text-right">{row.spec.k}</td>
                  <td className="px-4 py-2.5 text-right">{row.fixedBwRate.rsKbaud.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{row.fixedBwRate.rbKbps.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right">{row.spec.k.toFixed(1)}×</td>
                  <td className="px-4 py-2.5 text-right">{row.fixedBwRate.etaBpsHz.toFixed(3)}</td>
                  <td className="px-4 py-2.5 text-right">{formatSci(row.theory.pb, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mode (iii): Same Target BER + Cost & Energy */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4 flex-wrap">
          <div className="flex flex-col gap-1 max-w-2xl">
            <h3 className="text-sm font-semibold text-slate-900">
              (iii) Same Target BER = {targetBer.toExponential(1)} — Cost, Energy, and Complexity
            </h3>
            <p className="text-xs text-slate-600">
              Target BER ({targetBer.toExponential(1)}) and bit rate Rb ({targetRbKbps} kb/s) are held fixed while required Eb/N0 (solved by bisection), annual spectrum charge, and relative energy change.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cmp-price" className="text-xs font-medium text-slate-700">
              Spectrum price (ETB / kHz / month)
            </label>
            <input
              id="cmp-price"
              type="number"
              min={0}
              step={5}
              value={pricePerKhzMonth}
              onChange={(e) => setPricePerKhzMonth(Math.max(0, Number(e.target.value) || 0))}
              className="w-40 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
            <span className="text-[11px] font-medium text-amber-800">
              ILLUSTRATIVE ASSUMPTION, not a real tariff
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Modulation</th>
                <th className="px-4 py-2.5 font-medium text-right">Req. Eb/N0 (dB)</th>
                <th className="px-4 py-2.5 font-medium text-right">Gap vs BPSK (dB)</th>
                <th className="px-4 py-2.5 font-medium text-right">Relative Energy (×)</th>
                <th className="px-4 py-2.5 font-medium text-right">B (kHz)</th>
                <th className="px-4 py-2.5 font-medium text-right">Annual Charge (ETB)</th>
                <th className="px-4 py-2.5 font-medium text-center">
                  Hardware Complexity (1–5)
                  <div className="font-sans text-[10px] font-normal text-slate-500">
                    reasoned estimate, not an AWGN output
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparisonRows.map((row) => (
                <tr key={row.modId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-sans font-medium text-slate-900">
                    {row.spec.shortName}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                      ({row.theory.pbLabel})
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">{row.reqDb.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {row.gapDb >= 0 ? `+${row.gapDb.toFixed(2)}` : row.gapDb.toFixed(2)}
                  </td>
                  <td className="px-4 py-2.5 text-right">{row.linearRatio.toFixed(2)}×</td>
                  <td className="px-4 py-2.5 text-right">{row.spectral.bandwidthKhz.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right font-medium text-slate-900">
                    {formatCount(row.annualCost)}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input
                      type="number"
                      min={1}
                      max={5}
                      step={1}
                      aria-label={`Hardware complexity for ${row.spec.shortName}`}
                      value={complexity[row.modId]}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1)));
                        setComplexity((prev) => ({ ...prev, [row.modId]: v }));
                      }}
                      className="w-16 px-2 py-1 text-center font-mono text-xs bg-slate-50 border border-slate-300 rounded"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
          Annual spectrum charge = B (kHz) × {pricePerKhzMonth} ETB/kHz/month × 12 months. Idealized root-raised-cosine model.
        </div>
      </section>

      {/* Choose the Right Modulation Advisor */}
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Choose the Right Modulation
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Select a deployment scenario, adjust its assumptions if desired, and filter modulations that satisfy both BER and bandwidth constraints.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAdvisorApplied(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-4 h-4" />
            Choose the Right Modulation
          </button>
        </div>

        {/* Scenario selector */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {scenarios.map((sc) => {
            const active = sc.id === activeScenarioId;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setActiveScenarioId(sc.id)}
                className={`text-left p-4 rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50/70 border-blue-700 text-slate-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">{sc.title}</div>
                <div className="text-xs text-slate-600 mt-1 leading-relaxed">{sc.summary}</div>
              </button>
            );
          })}
        </div>

        {/* Editable scenario assumptions */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-col gap-1">
            <label htmlFor="sc-ebn0" className="text-xs font-medium text-slate-700">Eb/N0 (dB)</label>
            <input
              id="sc-ebn0"
              type="number"
              step={0.5}
              value={activeScenario.ebn0Db}
              onChange={(e) => updateScenario('ebn0Db', Number(e.target.value) || 0)}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sc-bw" className="text-xs font-medium text-slate-700">Available B (kHz)</label>
            <input
              id="sc-bw"
              type="number"
              min={1}
              step={10}
              value={activeScenario.availableBandwidthKhz}
              onChange={(e) => updateScenario('availableBandwidthKhz', Math.max(1, Number(e.target.value) || 1))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sc-ber" className="text-xs font-medium text-slate-700">Target BER</label>
            <select
              id="sc-ber"
              value={activeScenario.targetBer}
              onChange={(e) => updateScenario('targetBer', Number(e.target.value))}
              className="px-2.5 py-1.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            >
              <option value={1e-2}>1e-2</option>
              <option value={1e-3}>1e-3</option>
              <option value={1e-4}>1e-4</option>
              <option value={1e-5}>1e-5</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sc-rb" className="text-xs font-medium text-slate-700">Required Rb (kb/s)</label>
            <input
              id="sc-rb"
              type="number"
              min={1}
              step={10}
              value={activeScenario.requiredRbKbps}
              onChange={(e) => updateScenario('requiredRbKbps', Math.max(1, Number(e.target.value) || 1))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sc-alpha" className="text-xs font-medium text-slate-700">Roll-off alpha</label>
            <input
              id="sc-alpha"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={activeScenario.alpha}
              onChange={(e) => updateScenario('alpha', Math.max(0, Math.min(1, Number(e.target.value) || 0)))}
              className="px-2.5 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Recommendation output */}
        {advisorApplied ? (
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.1fr] gap-5 pt-2">
            <div className="flex flex-col gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-4">
                <div className="text-xs font-medium text-slate-500">Recommended Modulation</div>
                <div className="text-xl font-semibold text-slate-900 mt-0.5">
                  {recommendation.recommended ? recommendation.recommended.name : 'No eligible scheme'}
                </div>
                <p className="text-xs text-slate-700 leading-relaxed mt-2">
                  {recommendation.justification}
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-medium">Scheme</th>
                      <th className="px-3 py-2 font-medium text-right">BER</th>
                      <th className="px-3 py-2 font-medium text-right">B (kHz)</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recommendation.candidates.map((c) => (
                      <tr key={c.spec.id} className={recommendation.recommended?.id === c.spec.id ? 'bg-blue-50/60' : ''}>
                        <td className="px-3 py-2 font-sans font-medium text-slate-900">{c.spec.shortName}</td>
                        <td className="px-3 py-2 text-right">{formatSci(c.theoryBer, 2)}</td>
                        <td className="px-3 py-2 text-right">{c.bandwidthKhz.toFixed(1)}</td>
                        <td className="px-3 py-2 font-sans">
                          {c.eligible ? (
                            <span className="font-medium text-emerald-700">
                              {recommendation.recommended?.id === c.spec.id ? 'Recommended' : 'Eligible'}
                            </span>
                          ) : (
                            <span className="text-red-700">
                              {!c.meetsBer && !c.meetsBw
                                ? 'Fails BER & B'
                                : !c.meetsBer
                                  ? 'Fails BER'
                                  : 'Exceeds B'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <BerCurveChart
              modIds={ALL_MODULATION_IDS}
              targetBerLine={activeScenario.targetBer}
              verticalMarkers={[
                {
                  ebn0Db: activeScenario.ebn0Db,
                  label: `Link ${activeScenario.ebn0Db} dB`,
                  color: '#0f172a',
                },
              ]}
              highlightModId={recommendation.recommended?.id}
              title={`Scenario BER Curves (${activeScenario.title})`}
              height={310}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
};
