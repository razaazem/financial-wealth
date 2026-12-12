import { useState } from 'react';
import { DEFAULT_PSX_INDICES } from '../data/kmi30Universe';
import type {
  ChartTimeframe,
  MonthlyDividendPoint,
  PortfolioSeriesPoint,
  PsxIndexCode,
  PsxIndexQuote,
} from '../types/portfolio';
import { formatPkr } from '../utils/portfolioMath';

export interface DonutSlice {
  label: string;
  value: number;
  pct: number;
  color: string;
  subtitle?: string;
}

export const CHART_HEX_PALETTE = [
  '#047857', // emerald-700
  '#0d9488', // teal-600
  '#0369a1', // sky-700
  '#4f46e5', // indigo-600
  '#d97706', // amber-600
  '#475569', // slate-600
  '#0e7490', // cyan-700
  '#be123c', // rose-700
];

function formatCompactPkr(v: number): string {
  if (Math.abs(v) >= 1_000_000) {
    return `${(v / 1_000_000).toFixed(2)}M`;
  }
  if (Math.abs(v) >= 1_000) {
    return `${(v / 1_000).toFixed(0)}K`;
  }
  return v.toFixed(0);
}

interface PerformanceComparisonChartProps {
  series: PortfolioSeriesPoint[];
  timeframe: ChartTimeframe;
  onChangeTimeframe: (tf: ChartTimeframe) => void;
  kmi30IndexPoints: number;
  kse100IndexPoints?: number;
  indices?: PsxIndexQuote[];
}

export function PerformanceComparisonChart({
  series,
  timeframe,
  onChangeTimeframe,
  kmi30IndexPoints,
  kse100IndexPoints,
  indices,
}: PerformanceComparisonChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [scaleMode, setScaleMode] = useState<'PCT' | 'VALUE'>('PCT');
  const [selectedCodes, setSelectedCodes] = useState<PsxIndexCode[]>([
    'KMI30',
    'KSE100',
    'KMIALLSHR',
  ]);

  const effectiveIndices = indices && indices.length > 0 ? indices : DEFAULT_PSX_INDICES;
  const activeBenchmarks = effectiveIndices.filter((idx) => selectedCodes.includes(idx.code));

  function toggleIndex(code: PsxIndexCode) {
    setSelectedCodes((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code],
    );
  }

  const width = 680;
  const height = 250;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getPortMetric = (p: PortfolioSeriesPoint) =>
    scaleMode === 'PCT' ? p.portfolioReturnPct : p.portfolioValue;

  const getIndexMetric = (p: PortfolioSeriesPoint, code: PsxIndexCode) => {
    if (scaleMode === 'PCT') {
      return p.indexReturnsPct?.[code] ?? p.benchmarkReturnPct;
    }
    return p.indexValues?.[code] ?? p.benchmarkValue;
  };

  const allVals = series.flatMap((p) => [
    getPortMetric(p),
    ...activeBenchmarks.map((idx) => getIndexMetric(p, idx.code)),
  ]);
  const rawMin = allVals.length > 0 ? Math.min(...allVals) : 0;
  const rawMax = allVals.length > 0 ? Math.max(...allVals) : scaleMode === 'PCT' ? 10 : 100;
  const minSpan = scaleMode === 'PCT' ? 4 : 1000;
  const span = Math.max(minSpan, rawMax - rawMin);
  const yMin = scaleMode === 'VALUE' ? Math.max(0, rawMin - span * 0.14) : rawMin - span * 0.14;
  const yMax = rawMax + span * 0.14;

  const getX = (idx: number) =>
    series.length > 1 ? padLeft + (idx / (series.length - 1)) * plotW : padLeft + plotW / 2;
  const getY = (val: number) =>
    padTop + plotH - ((val - yMin) / Math.max(0.01, yMax - yMin)) * plotH;

  const portPoints = series.map(
    (p, i) => `${getX(i).toFixed(1)},${getY(getPortMetric(p)).toFixed(1)}`,
  );
  const areaPath =
    series.length > 0
      ? `M ${getX(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${portPoints.join(' L ')} L ${getX(series.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
      : '';

  const activePoint =
    hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : series[series.length - 1];
  const yTicks = [0, 0.33, 0.66, 1].map((t) => yMin + (yMax - yMin) * t);

  const kmi30Quote = effectiveIndices.find((x) => x.code === 'KMI30');
  const kse100Quote = effectiveIndices.find((x) => x.code === 'KSE100');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Portfolio vs PSX Indices Benchmark Comparison
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            KMI-30: {(kmi30Quote?.points ?? kmi30IndexPoints).toLocaleString()}
            {(kse100Quote?.points ?? kse100IndexPoints)
              ? ` · KSE-100: ${(kse100Quote?.points ?? kse100IndexPoints)!.toLocaleString()}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              data-testid="chart-mode-pct"
              onClick={() => setScaleMode('PCT')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scaleMode === 'PCT'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              % Return
            </button>
            <button
              type="button"
              data-testid="chart-mode-pkr"
              onClick={() => setScaleMode('VALUE')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scaleMode === 'VALUE'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              PKR Pace
            </button>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['1M', '3M', '6M', '1Y'] as ChartTimeframe[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeTimeframe(tf)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Index Toggle Selector */}
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Compare against PSX indices"
      >
        <span className="text-xs font-medium text-slate-500 mr-1">Benchmarks:</span>
        {effectiveIndices.map((idx) => {
          const active = selectedCodes.includes(idx.code);
          return (
            <button
              key={idx.code}
              type="button"
              data-testid={`index-toggle-${idx.code}`}
              aria-pressed={active}
              onClick={() => toggleIndex(idx.code)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white border-slate-300 text-slate-900 shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800'
              }`}
            >
              <span
                className="w-2.5 h-2 rounded-xs shrink-0"
                style={{ backgroundColor: active ? idx.color : '#cbd5e1' }}
                aria-hidden="true"
              />
              <span>{idx.name}</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                {idx.changePct >= 0 ? '+' : ''}
                {idx.changePct.toFixed(2)}%
              </span>
            </button>
          );
        })}
      </div>

      {/* Live Multi-Series Readout Strip */}
      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium text-slate-500">{activePoint.label}</span>
            <span className="inline-flex items-center gap-1.5 text-slate-900 font-mono tabular-nums font-semibold">
              <span className="w-2.5 h-0.5 bg-emerald-700 inline-block" aria-hidden="true" />
              Portfolio:{' '}
              {scaleMode === 'PCT'
                ? `${activePoint.portfolioReturnPct >= 0 ? '+' : ''}${activePoint.portfolioReturnPct.toFixed(1)}% (${formatPkr(activePoint.portfolioValue)})`
                : `${formatPkr(activePoint.portfolioValue)} (${activePoint.portfolioReturnPct >= 0 ? '+' : ''}${activePoint.portfolioReturnPct.toFixed(1)}%)`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
            {activeBenchmarks.map((idx) => {
              const ret = activePoint.indexReturnsPct?.[idx.code] ?? activePoint.benchmarkReturnPct;
              const val = activePoint.indexValues?.[idx.code] ?? activePoint.benchmarkValue;
              return (
                <span key={idx.code} className="inline-flex items-center gap-1.5 text-slate-700">
                  <span
                    className="w-2.5 h-0.5 inline-block border-t-2 border-dashed"
                    style={{ borderColor: idx.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {idx.code}:{' '}
                    {scaleMode === 'PCT'
                      ? `${ret >= 0 ? '+' : ''}${ret.toFixed(1)}%`
                      : formatCompactPkr(val)}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          data-testid="performance-line-chart"
          role="img"
          aria-label="Portfolio performance line graph compared with PSX benchmarks"
          className="w-full h-auto block select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="mizanPortFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#047857" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#047857" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid Lines & Y Labels */}
          {yTicks.map((tickVal, idx) => {
            const y = getY(tickVal);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {scaleMode === 'PCT'
                    ? `${tickVal >= 0 ? '+' : ''}${tickVal.toFixed(0)}%`
                    : formatCompactPkr(tickVal)}
                </text>
              </g>
            );
          })}

          {/* Area & Multi-Index Benchmark Lines */}
          {areaPath && <path d={areaPath} fill="url(#mizanPortFill)" />}

          {activeBenchmarks.map((idx) => {
            const pts = series.map(
              (p, i) => `${getX(i).toFixed(1)},${getY(getIndexMetric(p, idx.code)).toFixed(1)}`,
            );
            if (pts.length < 2) return null;
            return (
              <polyline
                key={idx.code}
                data-testid={`benchmark-line-${idx.code}`}
                fill="none"
                stroke={idx.color}
                strokeWidth="1.75"
                strokeDasharray={idx.code === 'KMI30' ? '6 3' : '3 3'}
                points={pts.join(' ')}
              />
            );
          })}

          {/* Portfolio Line */}
          {portPoints.length > 1 && (
            <polyline
              data-testid="portfolio-line"
              fill="none"
              stroke="#047857"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={portPoints.join(' ')}
            />
          )}

          {/* Hover Vertical Guide & Points */}
          {series.map((p, i) => {
            const x = getX(i);
            const py = getY(getPortMetric(p));
            const isHovered = hoverIdx === i || (hoverIdx === null && i === series.length - 1);
            const slotW = series.length > 1 ? plotW / (series.length - 1) : plotW;
            const showXLabel = i === 0 || i === series.length - 1 || i % 2 === 0;

            return (
              <g key={`${p.label}-${i}`}>
                {isHovered && (
                  <>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={padTop + plotH}
                      stroke="#cbd5e1"
                      strokeWidth="1"
                    />
                    {activeBenchmarks.map((idx) => (
                      <circle
                        key={idx.code}
                        cx={x}
                        cy={getY(getIndexMetric(p, idx.code))}
                        r="3"
                        fill={idx.color}
                        stroke="#ffffff"
                        strokeWidth="1.25"
                      />
                    ))}
                    <circle cx={x} cy={py} r="4.5" fill="#047857" stroke="#ffffff" strokeWidth="2" />
                  </>
                )}

                {showXLabel && (
                  <text
                    x={x}
                    y={height - 8}
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {p.label}
                  </text>
                )}

                <rect
                  x={Math.max(padLeft, x - slotW / 2)}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface DonutAllocationChartProps {
  title: string;
  subtitle?: string;
  centerLabel: string;
  centerValue: string;
  slices: DonutSlice[];
  stacked?: boolean;
}

export function DonutAllocationChart({
  title,
  subtitle,
  centerLabel,
  centerValue,
  slices,
  stacked = false,
}: DonutAllocationChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const totalPct = slices.reduce((s, x) => s + Math.max(0, x.pct), 0) || 100;

  let cumulativeOffset = 0;
  const segments = slices.map((slice, idx) => {
    const portion = Math.max(0, slice.pct) / totalPct;
    const dashLen = portion * circumference;
    const dashOffset = -cumulativeOffset;
    cumulativeOffset += dashLen;
    return { ...slice, idx, dashLen, dashOffset };
  });

  const focused = activeIdx !== null ? segments[activeIdx] : null;

  return (
    <div className="space-y-4 min-w-0">
      <div>
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>

      <div
        className={`flex flex-col ${
          stacked ? 'items-center gap-4' : 'sm:flex-row items-center gap-4'
        } min-w-0`}
      >
        <div className="relative w-40 h-40 shrink-0">
          <svg
            viewBox="0 0 180 180"
            data-testid="donut-allocation-chart"
            role="img"
            aria-label={title}
            className="w-full h-full -rotate-90"
            onMouseLeave={() => setActiveIdx(null)}
          >
            <circle
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke="#f1f5f9"
              strokeWidth="18"
            />
            {segments.map((seg) => (
              <circle
                key={`${seg.label}-${seg.idx}`}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={activeIdx === seg.idx ? 22 : 18}
                strokeDasharray={`${seg.dashLen} ${circumference}`}
                strokeDashoffset={seg.dashOffset}
                className="transition-all duration-150 cursor-pointer"
                onMouseEnter={() => setActiveIdx(seg.idx)}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5 pointer-events-none">
            <span className="text-[10px] font-medium text-slate-500 truncate max-w-[96px]">
              {focused ? focused.label : centerLabel}
            </span>
            <span className="text-[11px] font-semibold text-slate-900 font-mono tabular-nums mt-0.5 leading-tight">
              {focused ? `${focused.pct.toFixed(1)}%` : centerValue}
            </span>
          </div>
        </div>

        <div className="flex-1 w-full min-w-0 divide-y divide-slate-100">
          {segments.map((seg) => (
            <div
              key={`${seg.label}-${seg.idx}`}
              onMouseEnter={() => setActiveIdx(seg.idx)}
              onMouseLeave={() => setActiveIdx(null)}
              className={`py-1.5 px-1.5 rounded flex items-center justify-between gap-2 text-xs transition-colors min-w-0 ${
                activeIdx === seg.idx ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="text-slate-700 font-medium truncate">{seg.label}</span>
              </div>
              <div className="font-mono tabular-nums text-slate-900 font-medium shrink-0">
                {seg.pct.toFixed(1)}%
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface WeightBarItem {
  symbol: string;
  label?: string;
  actualPct: number;
  targetPct?: number;
  secondaryLabel?: string;
}

export function WeightComparisonBarChart({
  title,
  subtitle,
  items,
  actualLabel = 'Current %',
  targetLabel = 'Target / PSX %',
}: {
  title: string;
  subtitle?: string;
  items: WeightBarItem[];
  actualLabel?: string;
  targetLabel?: string;
}) {
  const maxPct = Math.max(
    15,
    ...items.flatMap((i) => [i.actualPct, i.targetPct ?? 0]),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-700" aria-hidden="true" />
            <span>{actualLabel}</span>
          </span>
          {items.some((i) => i.targetPct !== undefined) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-600" aria-hidden="true" />
              <span>{targetLabel}</span>
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3" data-testid="weight-comparison-bars">
        {items.map((item) => {
          const actualW = Math.min(100, (item.actualPct / maxPct) * 100);
          const targetW =
            item.targetPct !== undefined ? Math.min(100, (item.targetPct / maxPct) * 100) : 0;

          return (
            <div key={item.symbol} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-slate-900 w-14 shrink-0">{item.symbol}</span>
                  {item.label && (
                    <span className="text-slate-500 truncate">{item.label}</span>
                  )}
                </div>
                <div className="font-mono tabular-nums text-slate-700 shrink-0">
                  <span>{item.actualPct.toFixed(1)}%</span>
                  {item.targetPct !== undefined && (
                    <span className="text-sky-700 ml-2">→ {item.targetPct.toFixed(1)}%</span>
                  )}
                  {item.secondaryLabel && (
                    <span className="text-slate-500 ml-2">{item.secondaryLabel}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-700 rounded-full transition-all"
                    style={{ width: `${Math.max(2, actualW)}%` }}
                  />
                </div>
                {item.targetPct !== undefined && (
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-600 rounded-full transition-all"
                      style={{ width: `${Math.max(2, targetW)}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MonthlyDividendBarChart({
  data,
}: {
  data: MonthlyDividendPoint[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    1000,
    ...data.map((d) => d.receivedNet + d.upcomingNet),
  );

  if (data.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-slate-500">
        Log dividend payouts below to see your monthly net dividend chart.
      </div>
    );
  }

  const focused = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Monthly Net Dividend Cashflow
          </h3>
          <p className="text-xs text-slate-500">
            {focused
              ? `${focused.label}: Received ${formatPkr(focused.receivedNet)} · Upcoming ${formatPkr(focused.upcomingNet)} (${focused.symbols.join(', ')})`
              : 'After WHT net payouts grouped by payout month'}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-700" aria-hidden="true" />
            <span>Received</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
            <span>Upcoming</span>
          </span>
        </div>
      </div>

      <div
        data-testid="monthly-dividend-chart"
        className="h-40 flex items-end gap-3 pt-4 pb-2 px-2 bg-slate-50 border border-slate-200 rounded-lg"
      >
        {data.map((m, idx) => {
          const total = m.receivedNet + m.upcomingNet;
          const recH = Math.max(m.receivedNet > 0 ? 6 : 0, (m.receivedNet / maxVal) * 100);
          const upH = Math.max(m.upcomingNet > 0 ? 6 : 0, (m.upcomingNet / maxVal) * 100);

          return (
            <div
              key={m.monthKey}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="flex-1 min-w-[44px] h-full flex flex-col items-center justify-end gap-1.5"
            >
              <span className="text-[10px] font-mono tabular-nums text-slate-600">
                {formatCompactPkr(total)}
              </span>
              <div className="w-full max-w-[38px] flex-1 flex flex-col justify-end rounded-t overflow-hidden">
                {m.upcomingNet > 0 && (
                  <div
                    className="w-full bg-amber-500 transition-all"
                    style={{ height: `${upH}%` }}
                  />
                )}
                {m.receivedNet > 0 && (
                  <div
                    className="w-full bg-emerald-700 transition-all"
                    style={{ height: `${recH}%` }}
                  />
                )}
              </div>
              <span className="text-[11px] font-mono text-slate-600 whitespace-nowrap">
                {m.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
