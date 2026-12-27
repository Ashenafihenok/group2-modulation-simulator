import React, { useMemo, useState } from 'react';
import { computeTheory, generateTheoryCurve, MODULATIONS, ModulationId } from '../lib/modulations';

export interface MeasuredPoint {
  modId: ModulationId;
  ebn0Db: number;
  ber: number; // measured BER (or detectionLimit95 if zeroErrors is true)
  errors: number;
  numBits: number;
  capped?: boolean;
  zeroErrors?: boolean;
  detectionLimit95?: number;
  label?: string;
}

export interface VerticalMarker {
  ebn0Db: number;
  label: string;
  color: string;
}

interface BerCurveChartProps {
  modIds: ModulationId[];
  measuredPoints?: MeasuredPoint[];
  minDb?: number;
  maxDb?: number;
  minExp?: number; // e.g. -6 for 1e-6
  maxExp?: number; // 0 for 1e0
  targetBerLine?: number | null;
  verticalMarkers?: VerticalMarker[];
  gapLabel?: string | null;
  title?: string;
  height?: number;
  showMetric?: 'pb' | 'ps';
  highlightModId?: ModulationId;
}

export const BerCurveChart: React.FC<BerCurveChartProps> = ({
  modIds,
  measuredPoints = [],
  minDb = 0,
  maxDb = 16,
  minExp = -6,
  maxExp = 0,
  targetBerLine = null,
  verticalMarkers = [],
  gapLabel = null,
  title = 'BER vs Eb/N0 (AWGN)',
  height = 340,
  showMetric = 'pb',
  highlightModId,
}) => {
  const [hoverDb, setHoverDb] = useState<number | null>(null);

  const viewW = 760;
  const viewH = height;
  const pad = { top: 28, right: 24, bottom: 44, left: 62 };
  const plotW = viewW - pad.left - pad.right;
  const plotH = viewH - pad.top - pad.bottom;

  const minY = Math.pow(10, minExp);
  const maxY = Math.pow(10, maxExp);

  const toX = (db: number) => pad.left + ((db - minDb) / (maxDb - minDb)) * plotW;
  const toY = (val: number) => {
    const clamped = Math.max(minY, Math.min(maxY, val));
    const logVal = Math.log10(clamped);
    return pad.top + ((maxExp - logVal) / (maxExp - minExp)) * plotH;
  };

  const curves = useMemo(() => {
    return modIds.map((modId) => {
      const spec = MODULATIONS[modId];
      const pts = generateTheoryCurve(modId, minDb, maxDb, 0.2);
      const segments: string[] = [];
      let prev: { db: number; val: number } | null = null;
      let started = false;
      for (const pt of pts) {
        const val = showMetric === 'pb' ? pt.pb : pt.ps;
        if (val >= minY) {
          const x = toX(pt.ebn0Db).toFixed(2);
          const y = toY(val).toFixed(2);
          segments.push(`${started ? 'L' : 'M'}${x},${y}`);
          started = true;
        } else if (started && prev && prev.val > minY && val > 0) {
          // Interpolate crossing at log10(minY)
          const l1 = Math.log10(prev.val);
          const l2 = Math.log10(val);
          const frac = (minExp - l1) / (l2 - l1);
          const crossDb = prev.db + frac * (pt.ebn0Db - prev.db);
          segments.push(`L${toX(crossDb).toFixed(2)},${toY(minY).toFixed(2)}`);
          started = false;
        } else {
          started = false;
        }
        prev = { db: pt.ebn0Db, val };
      }
      const isApprox = showMetric === 'pb' ? spec.theoryBerLabel === 'approximation' : spec.theorySerLabel === 'approximation';
      return { modId, spec, d: segments.join(' '), isApprox };
    });
  }, [modIds, minDb, maxDb, minY, showMetric, viewH]);

  const xTicks = useMemo(() => {
    const ticks: number[] = [];
    const step = maxDb - minDb <= 16 ? 2 : 4;
    for (let db = minDb; db <= maxDb + 1e-6; db += step) {
      ticks.push(db);
    }
    return ticks;
  }, [minDb, maxDb]);

  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let e = maxExp; e >= minExp; e--) {
      ticks.push(e);
    }
    return ticks;
  }, [minExp, maxExp]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * viewW;
    if (relX < pad.left || relX > viewW - pad.right) {
      setHoverDb(null);
      return;
    }
    const db = minDb + ((relX - pad.left) / plotW) * (maxDb - minDb);
    setHoverDb(Math.round(db * 4) / 4);
  };

  const targetY = targetBerLine && targetBerLine >= minY && targetBerLine <= maxY ? toY(targetBerLine) : null;

  return (
    <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <div className="flex items-center gap-4 text-[11px] text-slate-600 flex-wrap">
          {curves.map((c) => (
            <span key={c.modId} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <svg width="20" height="8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="20"
                  y2="4"
                  stroke={c.spec.color}
                  strokeWidth={highlightModId === c.modId ? 2.6 : 1.9}
                  strokeDasharray={c.isApprox ? '4 2.5' : undefined}
                />
              </svg>
              <span className="font-medium text-slate-800">{c.spec.shortName}</span>
              <span className="text-slate-500">({c.isApprox ? 'approximation' : 'exact'})</span>
            </span>
          ))}
        </div>
      </div>

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          className="w-full h-auto block cursor-crosshair select-none"
          role="img"
          aria-label={title}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverDb(null)}
        >
          {/* Plot background */}
          <rect x={pad.left} y={pad.top} width={plotW} height={plotH} fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1" />

          {/* Minor horizontal log grid lines */}
          {yTicks.slice(0, -1).map((exp) =>
            [2, 3, 5, 7].map((mult) => {
              const val = mult * Math.pow(10, exp - 1);
              if (val < minY || val > maxY) return null;
              const y = toY(val);
              return <line key={`minor-${exp}-${mult}`} x1={pad.left} y1={y} x2={viewW - pad.right} y2={y} stroke="#eef2f6" strokeWidth="1" />;
            })
          )}

          {/* Major horizontal log grid lines */}
          {yTicks.map((exp) => {
            const y = toY(Math.pow(10, exp));
            return (
              <g key={`y-${exp}`}>
                <line x1={pad.left} y1={y} x2={viewW - pad.right} y2={y} stroke="#cbd5e1" strokeWidth="1" />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                  {exp === 0 ? '1' : `1e${exp}`}
                </text>
              </g>
            );
          })}

          {/* Major vertical grid lines */}
          {xTicks.map((db) => {
            const x = toX(db);
            return (
              <g key={`x-${db}`}>
                <line x1={x} y1={pad.top} x2={x} y2={pad.top + plotH} stroke="#e2e8f0" strokeWidth="1" />
                <text x={x} y={pad.top + plotH + 17} textAnchor="middle" fontSize="11" fill="#475569" fontFamily="IBM Plex Mono, monospace">
                  {db}
                </text>
              </g>
            );
          })}

          {/* Axis titles */}
          <text x={pad.left + plotW / 2} y={viewH - 8} textAnchor="middle" fontSize="12" fill="#334155" fontWeight="500">
            Eb/N0 (dB)
          </text>
          <text
            x={16}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fontSize="12"
            fill="#334155"
            fontWeight="500"
            transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
          >
            {showMetric === 'pb' ? 'Bit Error Rate (BER)' : 'Symbol Error Rate (SER)'}
          </text>

          {/* Horizontal target BER line */}
          {targetY !== null && targetBerLine !== null ? (
            <g>
              <line
                x1={pad.left}
                y1={targetY}
                x2={viewW - pad.right}
                y2={targetY}
                stroke="#0f172a"
                strokeWidth="1.25"
                strokeDasharray="6 4"
              />
              <text x={pad.left + 8} y={targetY - 5} fontSize="10.5" fill="#0f172a" fontFamily="IBM Plex Mono, monospace">
                Target BER = {targetBerLine.toExponential(1)}
              </text>
            </g>
          ) : null}

          {/* Vertical required Eb/N0 markers */}
          {verticalMarkers.map((vm, i) => {
            if (vm.ebn0Db < minDb || vm.ebn0Db > maxDb) return null;
            const x = toX(vm.ebn0Db);
            return (
              <g key={`vm-${i}`}>
                <line x1={x} y1={pad.top} x2={x} y2={pad.top + plotH} stroke={vm.color} strokeWidth="1.35" strokeDasharray="3 3" />
                <text
                  x={x}
                  y={pad.top - 8}
                  textAnchor={x > viewW - 90 ? 'end' : x < pad.left + 60 ? 'start' : 'middle'}
                  fontSize="10.5"
                  fontWeight="600"
                  fill={vm.color}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {vm.label}
                </text>
              </g>
            );
          })}

          {/* dB gap arrow between first two vertical markers */}
          {gapLabel && verticalMarkers.length >= 2 && targetY !== null ? (
            (() => {
              const x1 = toX(Math.max(minDb, Math.min(maxDb, verticalMarkers[0].ebn0Db)));
              const x2 = toX(Math.max(minDb, Math.min(maxDb, verticalMarkers[1].ebn0Db)));
              const arrowY = Math.min(pad.top + plotH - 18, targetY + 18);
              const leftX = Math.min(x1, x2);
              const rightX = Math.max(x1, x2);
              return (
                <g>
                  <line x1={leftX + 2} y1={arrowY} x2={rightX - 2} y2={arrowY} stroke="#0f172a" strokeWidth="1.4" />
                  <polygon points={`${leftX},${arrowY} ${leftX + 6},${arrowY - 3.5} ${leftX + 6},${arrowY + 3.5}`} fill="#0f172a" />
                  <polygon points={`${rightX},${arrowY} ${rightX - 6},${arrowY - 3.5} ${rightX - 6},${arrowY + 3.5}`} fill="#0f172a" />
                  <rect x={(leftX + rightX) / 2 - 44} y={arrowY - 17} width="88" height="14" rx="2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.75" />
                  <text
                    x={(leftX + rightX) / 2}
                    y={arrowY - 7}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fill="#0f172a"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {gapLabel}
                  </text>
                </g>
              );
            })()
          ) : null}

          {/* Theory curves */}
          {curves.map((c) => {
            const isDim = highlightModId && highlightModId !== c.modId;
            return (
              <path
                key={`curve-${c.modId}`}
                d={c.d}
                fill="none"
                stroke={c.spec.color}
                strokeWidth={highlightModId === c.modId ? 2.6 : 2}
                strokeDasharray={c.isApprox ? '6 3.5' : undefined}
                opacity={isDim ? 0.35 : 1}
              />
            );
          })}

          {/* Measured Monte Carlo scatter points */}
          {measuredPoints.map((pt, idx) => {
            if (pt.ebn0Db < minDb || pt.ebn0Db > maxDb) return null;
            const color = MODULATIONS[pt.modId].color;
            const x = toX(pt.ebn0Db);
            const plotVal = pt.zeroErrors ? pt.detectionLimit95 ?? pt.ber : pt.ber;
            if (plotVal < minY * 0.4) return null;
            const y = toY(plotVal);

            if (pt.zeroErrors) {
              // Upper bound downward arrow marker for zero errors
              return (
                <g key={`mp-${idx}`}>
                  <line x1={x} y1={y - 6} x2={x} y2={y + 6} stroke={color} strokeWidth="1.8" />
                  <polygon points={`${x},${y + 9} ${x - 4},${y + 2} ${x + 4},${y + 2}`} fill={color} />
                  <text
                    x={x + 6}
                    y={y + 3}
                    fontSize="9.5"
                    fontWeight="600"
                    fill={color}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {'<3/N'}
                  </text>
                </g>
              );
            }

            if (pt.capped) {
              // Hollow triangle for capped run (<100 errors)
              return (
                <g key={`mp-${idx}`}>
                  <polygon
                    points={`${x},${y - 5.5} ${x - 5.2},${y + 4.5} ${x + 5.2},${y + 4.5}`}
                    fill="#ffffff"
                    stroke={color}
                    strokeWidth="2"
                  />
                </g>
              );
            }

            return (
              <circle
                key={`mp-${idx}`}
                cx={x}
                cy={y}
                r="4.2"
                fill={color}
                stroke="#ffffff"
                strokeWidth="1.4"
              />
            );
          })}

          {/* Hover crosshair */}
          {hoverDb !== null ? (
            <line
              x1={toX(hoverDb)}
              y1={pad.top}
              x2={toX(hoverDb)}
              y2={pad.top + plotH}
              stroke="#64748b"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          ) : null}
        </svg>

        {/* Crosshair readout bar */}
        {hoverDb !== null ? (
          <div className="mt-2 flex items-center gap-4 text-[11px] font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-1.5 flex-wrap">
            <span className="font-semibold text-slate-900">Eb/N0 = {hoverDb.toFixed(2)} dB</span>
            {modIds.map((m) => {
              const t = computeTheory(m, hoverDb);
              const val = showMetric === 'pb' ? t.pb : t.ps;
              return (
                <span key={m} style={{ color: MODULATIONS[m].color }}>
                  {MODULATIONS[m].shortName}: {val.toExponential(2)}
                </span>
              );
            })}
          </div>
        ) : null}
      </div>

      {measuredPoints.length > 0 ? (
        <div className="flex items-center gap-4 text-[11px] text-slate-500 flex-wrap pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-800" />
            Measured (≥ 100 errors or full count)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <polygon points="6,1 1,10.5 11,10.5" fill="#ffffff" stroke="#1e293b" strokeWidth="1.8" />
            </svg>
            Capped (&lt; 100 errors)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="font-mono font-semibold text-slate-700">↓ &lt;3/N</span>
            Zero errors (upper bound)
          </span>
        </div>
      ) : null}
    </div>
  );
};
