import React, { useEffect, useRef } from 'react';
import { MODULATIONS, ModulationId } from '../lib/modulations';
import type { SimSamplePoint } from '../lib/simulation';

interface ConstellationCanvasProps {
  modId: ModulationId;
  title: string;
  subtitle?: string;
  scatterPoints?: SimSamplePoint[];
  showRegions?: boolean;
  showLabels?: boolean;
  showAngleGuide?: boolean;
  height?: number;
  range?: number;
  testId?: string;
}

const REGION_COLORS = [
  'rgba(29, 78, 216, 0.055)',
  'rgba(13, 148, 136, 0.055)',
  'rgba(217, 119, 6, 0.055)',
  'rgba(100, 116, 139, 0.055)',
  'rgba(124, 58, 237, 0.055)',
  'rgba(220, 38, 38, 0.045)',
  'rgba(2, 132, 199, 0.055)',
  'rgba(5, 150, 105, 0.055)',
];

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({
  modId,
  title,
  subtitle,
  scatterPoints,
  showRegions = true,
  showLabels = true,
  showAngleGuide = false,
  height = 300,
  range = 1.65,
  testId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const draw = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const rect = container.getBoundingClientRect();
      const width = Math.max(220, Math.floor(rect.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Clear background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      const pad = { top: 18, right: 20, bottom: 28, left: 32 };
      const plotW = width - pad.left - pad.right;
      const plotH = height - pad.top - pad.bottom;
      const side = Math.min(plotW, plotH);
      const originX = pad.left + (plotW - side) / 2 + side / 2;
      const originY = pad.top + (plotH - side) / 2 + side / 2;
      const scale = side / (2 * range);

      const x0 = originX - side / 2;
      const y0 = originY - side / 2;

      const toX = (i: number) => originX + i * scale;
      const toY = (q: number) => originY - q * scale;

      const spec = MODULATIONS[modId];
      const pts = spec.points;

      // Clip to plot square
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, side, side);
      ctx.clip();

      // Subtle Voronoi decision region shading
      if (showRegions) {
        if (modId === 'BPSK') {
          ctx.fillStyle = REGION_COLORS[0];
          ctx.fillRect(originX, y0, side / 2, side);
          ctx.fillStyle = REGION_COLORS[2];
          ctx.fillRect(x0, y0, side / 2, side);
        } else if (modId === 'QPSK') {
          const quadrants = [
            { x: originX, y: y0, c: REGION_COLORS[0] },
            { x: x0, y: y0, c: REGION_COLORS[1] },
            { x: x0, y: originY, c: REGION_COLORS[2] },
            { x: originX, y: originY, c: REGION_COLORS[3] },
          ];
          for (const quad of quadrants) {
            ctx.fillStyle = quad.c;
            ctx.fillRect(quad.x, quad.y, side / 2, side / 2);
          }
        } else if (modId === '8PSK') {
          const rOuter = side;
          for (let m = 0; m < 8; m++) {
            const center = (2 * Math.PI * m) / 8;
            const a1 = -(center + Math.PI / 8);
            const a2 = -(center - Math.PI / 8);
            ctx.beginPath();
            ctx.moveTo(originX, originY);
            ctx.arc(originX, originY, rOuter, a1, a2, false);
            ctx.closePath();
            ctx.fillStyle = REGION_COLORS[m % REGION_COLORS.length];
            ctx.fill();
          }
        } else if (modId === '16QAM') {
          const invSqrt10 = 1 / Math.sqrt(10);
          const bounds = [-range, -2 * invSqrt10, 0, 2 * invSqrt10, range];
          for (let yi = 0; yi < 4; yi++) {
            for (let xi = 0; xi < 4; xi++) {
              ctx.fillStyle = (xi + yi) % 2 === 0 ? 'rgba(29, 78, 216, 0.045)' : 'rgba(100, 116, 139, 0.02)';
              const rx = toX(bounds[xi]);
              const ry = toY(bounds[yi + 1]);
              const rw = (bounds[xi + 1] - bounds[xi]) * scale;
              const rh = (bounds[yi + 1] - bounds[yi]) * scale;
              ctx.fillRect(rx, ry, rw, rh);
            }
          }
        } else if (modId === '4PAM') {
          const invSqrt5 = 1 / Math.sqrt(5);
          const bounds = [-range, -2 * invSqrt5, 0, 2 * invSqrt5, range];
          for (let xi = 0; xi < 4; xi++) {
            ctx.fillStyle = xi % 2 === 0 ? 'rgba(124, 58, 237, 0.055)' : 'rgba(100, 116, 139, 0.025)';
            ctx.fillRect(toX(bounds[xi]), y0, (bounds[xi + 1] - bounds[xi]) * scale, side);
          }
        }
      }

      // Grid lines
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      for (let v = -1.5; v <= 1.5 + 1e-6; v += 0.5) {
        if (Math.abs(v) < 1e-6) continue;
        ctx.beginPath();
        ctx.moveTo(toX(v), y0);
        ctx.lineTo(toX(v), y0 + side);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x0, toY(v));
        ctx.lineTo(x0 + side, toY(v));
        ctx.stroke();
      }

      // Decision boundary lines
      if (showRegions) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        if (modId === 'BPSK') {
          ctx.beginPath();
          ctx.moveTo(originX, y0);
          ctx.lineTo(originX, y0 + side);
          ctx.stroke();
        } else if (modId === 'QPSK') {
          ctx.beginPath();
          ctx.moveTo(originX, y0);
          ctx.lineTo(originX, y0 + side);
          ctx.moveTo(x0, originY);
          ctx.lineTo(x0 + side, originY);
          ctx.stroke();
        } else if (modId === '8PSK') {
          for (let m = 0; m < 8; m++) {
            const ang = (2 * Math.PI * m) / 8 + Math.PI / 8;
            ctx.beginPath();
            ctx.moveTo(originX, originY);
            ctx.lineTo(toX(Math.cos(ang) * range * 1.5), toY(Math.sin(ang) * range * 1.5));
            ctx.stroke();
          }
        } else if (modId === '16QAM') {
          const invSqrt10 = 1 / Math.sqrt(10);
          for (const b of [-2 * invSqrt10, 0, 2 * invSqrt10]) {
            ctx.beginPath();
            ctx.moveTo(toX(b), y0);
            ctx.lineTo(toX(b), y0 + side);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x0, toY(b));
            ctx.lineTo(x0 + side, toY(b));
            ctx.stroke();
          }
        } else if (modId === '4PAM') {
          const invSqrt5 = 1 / Math.sqrt(5);
          for (const b of [-2 * invSqrt5, 0, 2 * invSqrt5]) {
            ctx.beginPath();
            ctx.moveTo(toX(b), y0);
            ctx.lineTo(toX(b), y0 + side);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // Main I/Q axes
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, originY);
      ctx.lineTo(x0 + side, originY);
      ctx.moveTo(originX, y0);
      ctx.lineTo(originX, y0 + side);
      ctx.stroke();

      // Unit energy circle for PSK modulations
      if (modId === 'BPSK' || modId === 'QPSK' || modId === '8PSK') {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(originX, originY, scale, 0, 2 * Math.PI);
        ctx.stroke();
      }

      // Optional decision half-angle guide for Group 2 geometry comparison
      if (showAngleGuide && (modId === 'BPSK' || modId === '8PSK')) {
        const halfAngle = modId === 'BPSK' ? Math.PI / 2 : Math.PI / 8;
        ctx.strokeStyle = spec.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(originX, originY, scale * 0.42, -halfAngle, 0, false);
        ctx.stroke();
        ctx.fillStyle = spec.color;
        ctx.font = '600 10px "IBM Plex Mono", monospace';
        const degText = modId === 'BPSK' ? '90°' : '22.5°';
        const labelAng = halfAngle / 2;
        ctx.fillText(degText, toX(Math.cos(labelAng) * 0.56) - 6, toY(Math.sin(labelAng) * 0.56) + 3);
      }

      // Scatter points: draw correct first, errors on top with distinct X shape
      if (scatterPoints && scatterPoints.length > 0) {
        const maxDraw = Math.min(scatterPoints.length, 5000);
        // Correct received samples
        ctx.fillStyle = 'rgba(29, 78, 216, 0.28)';
        for (let i = 0; i < maxDraw; i++) {
          const p = scatterPoints[i];
          if (p.isError) continue;
          const px = toX(p.rxI);
          const py = toY(p.rxQ);
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
        // Error received samples (crimson X markers for color-blind safety)
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.lineWidth = 1.25;
        for (let i = 0; i < maxDraw; i++) {
          const p = scatterPoints[i];
          if (!p.isError) continue;
          const px = toX(p.rxI);
          const py = toY(p.rxQ);
          ctx.beginPath();
          ctx.moveTo(px - 2.6, py - 2.6);
          ctx.lineTo(px + 2.6, py + 2.6);
          ctx.moveTo(px + 2.6, py - 2.6);
          ctx.lineTo(px - 2.6, py + 2.6);
          ctx.stroke();
        }
      }

      // Ideal constellation points
      for (const pt of pts) {
        const px = toX(pt.i);
        const py = toY(pt.q);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = spec.color;
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, 2 * Math.PI);
        ctx.fill();

        if (showLabels) {
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          const tw = ctx.measureText(pt.bits).width;
          let lx = px - tw / 2;
          let ly = py - 10;

          if (modId === '8PSK') {
            const ang = Math.atan2(pt.q, pt.i);
            lx = toX(Math.cos(ang) * 1.24) - tw / 2;
            ly = toY(Math.sin(ang) * 1.24) + 3.5;
          } else if (modId === 'BPSK') {
            lx = px - tw / 2;
            ly = py - 12;
          } else if (modId === '4PAM') {
            lx = px - tw / 2;
            ly = py - 13;
          } else if (modId === 'QPSK') {
            lx = px - tw / 2;
            ly = pt.q > 0 ? py - 10 : py + 17;
          } else if (modId === '16QAM') {
            lx = px - tw / 2;
            ly = pt.q > 0 ? py - 9 : py + 16;
          }

          // Subtle light halo for label readability over scatter
          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.fillRect(lx - 2, ly - 9, tw + 4, 12);
          ctx.fillStyle = '#0f172a';
          ctx.fillText(pt.bits, lx, ly);
        }
      }

      ctx.restore();

      // Plot frame border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y0, side, side);

      // Axis ticks & labels
      ctx.fillStyle = '#64748b';
      ctx.font = '400 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      for (const tick of [-1, 0, 1]) {
        ctx.fillText(tick.toFixed(0), toX(tick), y0 + side + 13);
      }
      ctx.fillStyle = '#334155';
      ctx.fillText('In-phase (I)', originX, y0 + side + 25);

      ctx.textAlign = 'right';
      for (const tick of [-1, 0, 1]) {
        ctx.fillText(tick.toFixed(0), x0 - 6, toY(tick) + 3.5);
      }
      ctx.save();
      ctx.translate(x0 - 22, originY);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.fillText('Quadrature (Q)', 0, 0);
      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [modId, scatterPoints, showRegions, showLabels, showAngleGuide, height, range]);

  const errorCount = scatterPoints ? scatterPoints.filter((p) => p.isError).length : 0;

  return (
    <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {subtitle ? <span className="text-xs text-slate-500 font-mono tabular-nums">{subtitle}</span> : null}
      </div>
      <div ref={containerRef} className="w-full" style={{ height }}>
        <canvas ref={canvasRef} data-testid={testId} className="block w-full h-full" />
      </div>
      <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 flex-wrap pt-1 border-t border-slate-100">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-slate-900 bg-white" />
            Ideal (Es = 1)
          </span>
          {scatterPoints && scatterPoints.length > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 bg-blue-700/50" />
                Correct rx
              </span>
              <span className="inline-flex items-center gap-1.5 text-red-700">
                <span className="font-mono font-bold leading-none">×</span>
                Error ({errorCount} shown)
              </span>
            </>
          ) : null}
        </div>
        <span className="font-mono text-slate-500">Gray mapping: YES</span>
      </div>
    </div>
  );
};
