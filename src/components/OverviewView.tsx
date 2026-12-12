import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import type {
  ChartTimeframe,
  EvaluatedAlert,
  FundAccount,
  Kmi30Stock,
  PortfolioSummary,
  PsxHolding,
  ShariahCategorySlice,
} from '../types/portfolio';
import {
  computeRebalancePlan,
  formatPkr,
  generatePortfolioPerformanceSeries,
} from '../utils/portfolioMath';
import {
  CHART_HEX_PALETTE,
  DonutAllocationChart,
  PerformanceComparisonChart,
  WeightComparisonBarChart,
} from './PortfolioCharts';

interface OverviewViewProps {
  portfolioName?: string;
  realizedPnl?: number;
  summary: PortfolioSummary;
  holdings: PsxHolding[];
  funds: FundAccount[];
  shariahBreakdown: ShariahCategorySlice[];
  evaluatedAlerts: EvaluatedAlert[];
  universeMap: Record<string, Kmi30Stock>;
  minStockTarget: number;
  maxStockCap: number;
  kmi30IndexPoints: number;
  kse100IndexPoints?: number;
  onNavigateTab: (tab: 'holdings' | 'screener' | 'rebalance' | 'funds' | 'dividends') => void;
  onOpenSnapModal: () => void;
  onOpenPortfolioManager?: () => void;
}

const CATEGORY_COLORS = [
  'bg-emerald-700',
  'bg-teal-600',
  'bg-sky-700',
  'bg-indigo-600',
  'bg-amber-600',
  'bg-slate-600',
  'bg-cyan-700',
  'bg-rose-700',
];

export function OverviewView({
  portfolioName = 'Main Shariah Portfolio',
  realizedPnl = 0,
  summary,
  holdings,
  funds,
  shariahBreakdown,
  evaluatedAlerts,
  universeMap,
  minStockTarget,
  maxStockCap,
  kmi30IndexPoints,
  kse100IndexPoints,
  onNavigateTab,
  onOpenSnapModal,
  onOpenPortfolioManager,
}: OverviewViewProps) {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('6M');
  const triggeredAlerts = evaluatedAlerts.filter((a) => a.triggered);

  const psxSharePct =
    summary.totalNetWorth > 0 ? (summary.psxMarketValue / summary.totalNetWorth) * 100 : 0;
  const fundsSharePct =
    summary.totalNetWorth > 0 ? (summary.fundsTotalValue / summary.totalNetWorth) * 100 : 0;

  const sectorCoveragePct = Math.min(100, (shariahBreakdown.length / 8) * 100);

  const coverageHeadline = `${shariahBreakdown.length} of 8 Shariah Sectors Covered`;

  const sortedHoldings = [...holdings]
    .map((h) => {
      const livePrice = universeMap[h.symbol]?.price ?? h.currentPrice;
      const marketValue = h.shares * livePrice;
      const costBasis = h.shares * h.avgCost;
      const pnl = marketValue - costBasis;
      const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      return { ...h, livePrice, marketValue, pnl, pnlPct };
    })
    .sort((a, b) => b.marketValue - a.marketValue);

  const performanceSeries = useMemo(
    () =>
      generatePortfolioPerformanceSeries(
        holdings,
        funds,
        universeMap,
        kmi30IndexPoints,
        timeframe,
      ),
    [holdings, funds, universeMap, kmi30IndexPoints, timeframe],
  );

  const assetMixSlices = useMemo(() => {
    const pqftVal = funds
      .filter((f) => f.provider === 'PQFT')
      .reduce((s, f) => s + f.currentValue, 0);
    const mahaanaVal = funds
      .filter((f) => f.provider === 'MAHAANA')
      .reduce((s, f) => s + f.currentValue, 0);
    const otherFundsVal = funds
      .filter((f) => f.provider !== 'PQFT' && f.provider !== 'MAHAANA')
      .reduce((s, f) => s + f.currentValue, 0);
    const total = Math.max(1, summary.totalNetWorth);

    const raw = [
      { label: 'PSX Shariah Equities', value: summary.psxMarketValue, color: CHART_HEX_PALETTE[0] },
      { label: 'PQFT Mutual Funds', value: pqftVal, color: CHART_HEX_PALETTE[2] },
      { label: 'Mahaana VPS & Funds', value: mahaanaVal, color: CHART_HEX_PALETTE[3] },
    ];
    if (otherFundsVal > 0) {
      raw.push({ label: 'Other Shariah AMCs', value: otherFundsVal, color: CHART_HEX_PALETTE[4] });
    }
    return raw
      .filter((r) => r.value > 0)
      .map((r) => ({
        ...r,
        pct: Number(((r.value / total) * 100).toFixed(1)),
      }));
  }, [funds, summary.psxMarketValue, summary.totalNetWorth]);

  const sectorDonutSlices = useMemo(
    () =>
      shariahBreakdown.map((slice, idx) => ({
        label: slice.category,
        value: slice.marketValue,
        pct: slice.weightPct,
        color: CHART_HEX_PALETTE[idx % CHART_HEX_PALETTE.length],
      })),
    [shariahBreakdown],
  );

  const rebalancePreview = useMemo(
    () =>
      computeRebalancePlan({
        holdings,
        universeMap,
        strategy: 'PSX_INDEX_WEIGHT',
      }),
    [holdings, universeMap],
  );

  const topWeightBars = useMemo(
    () =>
      [...rebalancePreview.rows]
        .sort((a, b) => b.currentWeightPct - a.currentWeightPct)
        .slice(0, 6)
        .map((r) => ({
          symbol: r.symbol,
          label: r.shariahCategory,
          actualPct: r.currentWeightPct,
          targetPct: r.psxBenchmarkWeightPct,
        })),
    [rebalancePreview.rows],
  );

  return (
    <div className="space-y-6">
      {holdings.length === 0 && funds.length === 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {portfolioName} is Ready
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              This portfolio has no PSX holdings or mutual funds yet. Purchase your first stock, add PQFT/Mahaana funds, or upload an Investify.pk snapshot.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('holdings')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
            >
              Purchase PSX Stock
            </button>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Upload Snapshot
            </button>
            {onOpenPortfolioManager && (
              <button
                type="button"
                onClick={onOpenPortfolioManager}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                Switch / Delete Portfolio
              </button>
            )}
          </div>
        </section>
      )}

      {/* Triggered Alerts Banner */}
      {triggeredAlerts.length > 0 && (
        <section
          aria-label="Triggered Portfolio Alerts"
          className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {triggeredAlerts.length} Active Alert{triggeredAlerts.length > 1 ? 's' : ''} Triggered
              </h2>
              <p className="text-sm text-slate-700 mt-0.5">
                {triggeredAlerts.map((t) => t.reason).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('dividends')}
            className="px-3.5 py-2 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Review Alerts
          </button>
        </section>
      )}

      {/* Executive KPI Strip */}
      <section
        aria-label="Portfolio Net Worth Summary"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Combined Shariah Net Worth
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.totalNetWorth)}
          </div>
          <div className="text-xs text-slate-600 flex items-center gap-1.5">
            <span>PSX {psxSharePct.toFixed(1)}%</span>
            <span aria-hidden="true">·</span>
            <span>Funds & VPS {fundsSharePct.toFixed(1)}%</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            PSX KMI-30 Equities
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.psxMarketValue)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums flex items-center gap-1 ${
              summary.psxUnrealizedPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {summary.psxUnrealizedPnl >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {summary.psxUnrealizedPnl >= 0 ? '+' : ''}
              {formatPkr(summary.psxUnrealizedPnl)} ({summary.psxUnrealizedPnlPct >= 0 ? '+' : ''}
              {summary.psxUnrealizedPnlPct.toFixed(2)}%)
              {realizedPnl !== 0 ? ` · Realized ${realizedPnl >= 0 ? '+' : ''}${formatPkr(realizedPnl)}` : ''}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            PQFT & Mahaana Funds
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.fundsTotalValue)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums flex items-center gap-1 ${
              summary.fundsPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {summary.fundsPnl >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {summary.fundsPnl >= 0 ? '+' : ''}
              {formatPkr(summary.fundsPnl)} ({summary.fundsPnlPct >= 0 ? '+' : ''}
              {summary.fundsPnlPct.toFixed(2)}%) · {funds.length} accounts
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Projected Annual Net Dividends
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.projectedAnnualDividendNet)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Net Yield {summary.portfolioDividendYieldPct.toFixed(2)}% · Charity{' '}
            {formatPkr(summary.shariahPurificationDue)}
          </div>
        </div>
      </section>

      {/* Sarmaya & Investify Charts Row: Growth Curve + Asset Allocation Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <PerformanceComparisonChart
            series={performanceSeries}
            timeframe={timeframe}
            onChangeTimeframe={setTimeframe}
            kmi30IndexPoints={kmi30IndexPoints}
            kse100IndexPoints={kse100IndexPoints}
          />
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5 min-w-0">
          <DonutAllocationChart
            title="Wealth Allocation Mix"
            subtitle="PSX equities vs PQFT & Mahaana"
            centerLabel="Net Worth"
            centerValue={formatPkr(summary.totalNetWorth)}
            slices={assetMixSlices}
            stacked
          />

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigateTab('rebalance')}
              className="font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-4 whitespace-nowrap"
            >
              Rebalance PSX Weights
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('funds')}
              className="font-medium text-slate-700 hover:text-slate-900 underline underline-offset-4 whitespace-nowrap"
            >
              Inspect Fund Holdings %
            </button>
          </div>
        </section>
      </div>

      {/* Main 2-Column Analytical Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Shariah Category Diversification */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Shariah-Compliant Category Diversification
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sector allocation across KMI-30 screened equity buckets
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('screener')}
              className="text-xs font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Explore KMI-30 Universe
            </button>
          </div>

          {shariahBreakdown.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                No PSX holdings yet. Add KMI-30 stocks or upload your Investify.pk snapshot.
              </p>
              <button
                type="button"
                onClick={onOpenSnapModal}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 transition-colors"
              >
                Upload Investify Snapshot
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Stacked Allocation Bar */}
              <div
                className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-100"
                role="img"
                aria-label="Shariah sector diversification stacked bar"
              >
                {shariahBreakdown.map((slice, idx) => (
                  <div
                    key={slice.category}
                    className={`${CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} h-full transition-all`}
                    style={{ width: `${Math.max(slice.weightPct, 1)}%` }}
                    title={`${slice.category}: ${slice.weightPct}%`}
                  />
                ))}
              </div>

              {/* Clean Category Rows */}
              <div className="divide-y divide-slate-100">
                {shariahBreakdown.map((slice, idx) => (
                  <div
                    key={slice.category}
                    className="py-2.5 flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-sm shrink-0 ${
                          CATEGORY_COLORS[idx % CATEGORY_COLORS.length]
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {slice.category}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {slice.stockCount} stock{slice.stockCount > 1 ? 's' : ''} ·{' '}
                          {slice.symbols.join(', ')}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="font-medium text-slate-900">
                        {formatPkr(slice.marketValue)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {slice.weightPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Portfolio Breadth & Sector Coverage + Asset Mix */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Portfolio Breadth & Sector Coverage
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Unlimited PSX equities & Shariah mutual funds supported
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium text-slate-700">{coverageHeadline}</span>
                <span
                  data-testid="stock-cap-counter"
                  className="text-xl font-semibold text-slate-900 font-mono tabular-nums"
                >
                  {summary.distinctStockCount} Stocks
                </span>
              </div>

              <div className="relative h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full transition-all bg-emerald-700"
                  style={{ width: `${sectorCoveragePct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                <span>{summary.distinctStockCount} equities</span>
                <span>{funds.length} mutual funds / VPS</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>
                Add or upload any number of PSX tickers and MUFAP mutual funds without restriction.
              </span>
            </div>
          </div>

          {/* Asset Class & Shariah Reserve Summary */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Total Wealth Structure
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('funds')}
                className="text-xs font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-4"
              >
                Manage Funds
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">PSX KMI-30 Direct Equities</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatPkr(summary.psxMarketValue)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">PQFT Low-Risk Shariah Mutual Fund</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatPkr(
                    funds
                      .filter((f) => f.provider === 'PQFT')
                      .reduce((s, f) => s + f.currentValue, 0),
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Mahaana Retirement Plan (VPS)</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatPkr(
                    funds
                      .filter((f) => f.provider === 'MAHAANA')
                      .reduce((s, f) => s + f.currentValue, 0),
                  )}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Shariah Sector Donut + PSX Weightage Drift Bars */}
      {holdings.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <DonutAllocationChart
              title="Shariah Sector Exposure"
              subtitle="Distribution across KMI & KSE-100 Shariah categories"
              centerLabel="PSX Equity"
              centerValue={formatPkr(summary.psxMarketValue)}
              slices={sectorDonutSlices}
            />
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <WeightComparisonBarChart
              title="Top Holdings Weight vs PSX Benchmark %"
              subtitle="Compare current stock concentration against PSX KMI index weightage"
              items={topWeightBars}
              actualLabel="Current %"
              targetLabel="PSX Index Target %"
            />
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-mono tabular-nums">
                Max drift: {rebalancePreview.maxDriftPct.toFixed(1)}%
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('rebalance')}
                className="font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-4 whitespace-nowrap"
              >
                Open Full Rebalance & Diversification Tool
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Top PSX Holdings Preview */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active PSX Portfolio Snapshot
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live valuation against DPS PSX quotes · {holdings.length} active position
              {holdings.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Upload Investify Snap
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('holdings')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0"
            >
              Manage Holdings
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Ticker & Company</th>
                <th className="py-3 px-4">Shariah Category</th>
                <th className="py-3 px-4 text-right">Shares</th>
                <th className="py-3 px-4 text-right">Avg Cost</th>
                <th className="py-3 px-4 text-right">Live Price</th>
                <th className="py-3 px-4 text-right">Market Value</th>
                <th className="py-3 px-4 text-right">Unrealized P&L</th>
                <th className="py-3 px-4 text-right">Weight</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedHoldings.map((h) => {
                const weight =
                  summary.psxMarketValue > 0
                    ? (h.marketValue / summary.psxMarketValue) * 100
                    : 0;
                return (
                  <tr key={h.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{h.symbol}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">
                        {h.name}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {h.shariahCategory}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {h.shares.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {h.avgCost.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {h.livePrice.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatPkr(h.marketValue)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        h.pnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {h.pnl >= 0 ? '+' : ''}
                      {formatPkr(h.pnl)} ({h.pnlPct >= 0 ? '+' : ''}
                      {h.pnlPct.toFixed(1)}%)
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {weight.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
