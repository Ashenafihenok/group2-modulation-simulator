import React from 'react';

interface MetricCardProps {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  tone?: 'default' | 'accent' | 'warning' | 'danger';
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  unit,
  note,
  tone = 'default',
}) => {
  const valueColor =
    tone === 'accent'
      ? 'text-blue-700'
      : tone === 'warning'
        ? 'text-amber-700'
        : tone === 'danger'
          ? 'text-red-700'
          : 'text-slate-900';

  return (
    <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-col gap-1 min-w-0">
      <div className="text-xs font-medium text-slate-500 truncate">{label}</div>
      <div className="flex items-baseline gap-1.5 min-w-0">
        <span className={`font-mono tabular-nums text-xl font-semibold tracking-tight truncate ${valueColor}`}>
          {value}
        </span>
        {unit ? <span className="text-xs font-mono text-slate-500 shrink-0">{unit}</span> : null}
      </div>
      {note ? <div className="text-[11px] text-slate-500 leading-snug">{note}</div> : null}
    </div>
  );
};
