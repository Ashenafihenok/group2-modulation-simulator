import React, { useState } from 'react';
import { Download, Play, RefreshCw } from 'lucide-react';
import { ALL_MODULATION_IDS, MODULATIONS, ModulationId } from '../lib/modulations';
import { computeAutoBitCount, toValidationRow, ValidationRow } from '../lib/simulation';
import { simWorkerClient } from '../lib/workerClient';
import { csvEscape, formatCompactBits, formatCount, formatSci } from '../lib/math';
import { BerCurveChart, MeasuredPoint } from './BerCurveChart';

interface ValidationViewProps {
  defaultModId: ModulationId;
  seed: number;
}

export const ValidationView: React.FC<ValidationViewProps> = ({ defaultModId, seed }) => {
  const [modId, setModId] = useState<ModulationId>(defaultModId);
  const [ebn0ListText, setEbn0ListText] = useState('0, 4, 8, 10');
  const [targetErrors, setTargetErrors] = useState(100);
  const [rows, setRows] = useState<ValidationRow[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunValidation = async () => {
    setErrorMsg(null);
    const parsedPoints = ebn0ListText
      .split(/[\s,;]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= -2 && n <= 20);
    if (parsedPoints.length === 0) {
      setErrorMsg('Enter at least one valid Eb/N0 value between -2 and 20 dB.');
      return;
    }

    const plan = parsedPoints.map((db) => {
      const auto = computeAutoBitCount(modId, db, targetErrors, 3000, 1e7);
      return { db, ...auto };
    });

    setRunning(true);
    setProgress(0);
    try {
      const jobs = plan.map((p, idx) => ({
        modId,
        ebn0Db: p.db,
        numBits: p.numBits,
        seed: seed + idx * 17,
        maxScatterPoints: 0,
        traceCount: 0,
      }));
      const results = await simWorkerClient.runBatch(jobs, (frac, label) => {
        setProgress(frac);
        if (label) setStatusLabel(label);
      });
      setRows(results.map((res, idx) => toValidationRow(res, plan[idx].capped)));
    } finally {
      setRunning(false);
      setStatusLabel('');
    }
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const header = [
      'modulation',
      'ebn0_db',
      'num_bits',
      'errors',
      'measured_ber',
      'theory_ber',
      'theory_label',
      'ratio_measured_to_theory',
      'capped_at_1e7',
      'within_2_over_sqrt_errors',
    ];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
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
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `validation_${modId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const measuredPoints: MeasuredPoint[] = rows.map((r) => ({
    modId: r.modId,
    ebn0Db: r.ebn0Db,
    ber: r.measuredBer,
    errors: r.bitErrors,
    numBits: r.numBits,
    capped: r.capped && r.bitErrors < targetErrors,
    zeroErrors: r.zeroErrors,
    detectionLimit95: r.detectionLimit95,
  }));

  return (
    <div className="flex flex-col gap-6">
      <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monte Carlo Validation Panel
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Automatically selects N per Eb/N0 point to expect at least {targetErrors} bit errors (capped at 1e7 bits) and checks whether measured BER agrees with theory within ±2/√errors.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleRunValidation}
              disabled={running}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md cursor-pointer whitespace-nowrap"
            >
              {running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {running ? `Running (${Math.round(progress * 100)}%)` : 'Run Validation'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="val-mod" className="text-xs font-medium text-slate-700">Modulation</label>
            <select
              id="val-mod"
              value={modId}
              onChange={(e) => setModId(e.target.value as ModulationId)}
              className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md"
            >
              {ALL_MODULATION_IDS.map((id) => (
                <option key={id} value={id}>{MODULATIONS[id].shortName}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="val-points" className="text-xs font-medium text-slate-700">Eb/N0 points (dB)</label>
            <input
              id="val-points"
              type="text"
              value={ebn0ListText}
              onChange={(e) => setEbn0ListText(e.target.value)}
              className="px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="val-target-err" className="text-xs font-medium text-slate-700">Target expected errors</label>
            <input
              id="val-target-err"
              type="number"
              min={20}
              max={1000}
              step={20}
              value={targetErrors}
              onChange={(e) => setTargetErrors(Math.max(20, Math.min(1000, Number(e.target.value) || 100)))}
              className="px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {errorMsg ? <p className="text-xs text-red-700">{errorMsg}</p> : null}
        {running ? (
          <div className="flex flex-col gap-1">
            <div className="w-full h-1.5 bg-slate-100 rounded overflow-hidden">
              <div className="h-full bg-blue-700 transition-all duration-150" style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }} />
            </div>
            {statusLabel ? <span className="text-[11px] font-mono text-slate-500">{statusLabel}</span> : null}
          </div>
        ) : null}
      </section>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-baseline justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-slate-900">
            Validation Results — {MODULATIONS[modId].shortName}
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Theory label: {MODULATIONS[modId].theoryBerLabel}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Eb/N0 (dB)</th>
                <th className="px-4 py-2.5 font-medium text-right">N (bits)</th>
                <th className="px-4 py-2.5 font-medium text-right">Errors</th>
                <th className="px-4 py-2.5 font-medium text-right">Measured BER</th>
                <th className="px-4 py-2.5 font-medium text-right">Theory BER</th>
                <th className="px-4 py-2.5 font-medium text-right">Ratio</th>
                <th className="px-4 py-2.5 font-medium">±2/√errors</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length > 0 ? (
                rows.map((r) => (
                  <tr key={r.ebn0Db} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{r.ebn0Db.toFixed(1)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {formatCompactBits(r.numBits)}
                      {r.capped ? <span className="ml-1 text-[10px] text-amber-700 font-sans">(cap)</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatCount(r.bitErrors)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {r.zeroErrors ? `< ${formatSci(r.detectionLimit95, 2)}` : formatSci(r.measuredBer, 3)}
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatSci(r.theoryBer, 3)}</td>
                    <td className="px-4 py-2.5 text-right">{r.ratio !== null ? r.ratio.toFixed(3) : '—'}</td>
                    <td className="px-4 py-2.5 font-sans">
                      {r.zeroErrors ? (
                        <span className="text-amber-800">BER &lt; 3/N (zero errors)</span>
                      ) : r.withinTwoSigma ? (
                        <span className="font-medium text-emerald-700">
                          Pass (±{((r.boundHalfWidth ?? 0) * 100).toFixed(1)}%)
                        </span>
                      ) : (
                        <span className="font-medium text-red-700">
                          Outside (±{((r.boundHalfWidth ?? 0) * 100).toFixed(1)}%)
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500 font-sans">
                    Click Run Validation to execute automated Monte Carlo trials across the selected Eb/N0 values.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <BerCurveChart
        modIds={[modId]}
        measuredPoints={measuredPoints}
        minDb={0}
        maxDb={16}
        minExp={-7}
        maxExp={0}
        title={`${MODULATIONS[modId].shortName} Measured Validation vs Theory`}
      />
    </div>
  );
};
