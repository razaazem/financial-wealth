import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  FolderKanban,
  Plus,
  Wallet,
} from 'lucide-react';
import type {
  ChartTimeframe,
  EvaluatedAlert,
  FundAccount,
  Kmi30Stock,
  PortfolioSummary,
  PsxHolding,
  PsxIndexQuote,
  ShariahCategorySlice,
} from '../types/portfolio';
import {
  computeConsolidatedPortfolioTotals,
  formatPkr,
  generatePortfolioPerformanceSeries,
  type PortfolioOverviewMetric,
} from '../utils/portfolioMath';
import {
  CHART_HEX_PALETTE,
  DonutAllocationChart,
  PerformanceComparisonChart,
} from './PortfolioCharts';
import { STRATEGY_BADGE_CLASSES, STRATEGY_TYPE_LABELS } from './PortfolioManagerModal';

interface OverviewViewProps {
  portfolioName?: string;
  activePortfolioId: string;
  portfolioMetrics: PortfolioOverviewMetric[];
  realizedPnl?: number;
  pendingDividendCount?: number;
  summary: PortfolioSummary;
  holdings: PsxHolding[];
  funds: FundAccount[];
  shariahBreakdown: ShariahCategorySlice[];
  evaluatedAlerts: EvaluatedAlert[];
  universeMap: Record<string, Kmi30Stock>;
  kmi30IndexPoints: number;
  kse100IndexPoints?: number;
  indices?: PsxIndexQuote[];
  onSelectPortfolio: (portfolioId: string) => void;
  onNavigateTab: (tab: 'holdings' | 'screener' | 'rebalance' | 'funds' | 'dividends') => void;
  onOpenSnapModal: () => void;
  onOpenPortfolioManager: () => void;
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
  portfolioName = 'Main Long-Term Portfolio',
  activePortfolioId,
  portfolioMetrics,
  realizedPnl = 0,
  pendingDividendCount = 0,
  summary,
  holdings,
  funds,
  shariahBreakdown,
  evaluatedAlerts,
  universeMap,
  kmi30IndexPoints,
  kse100IndexPoints,
  indices,
  onSelectPortfolio,
  onNavigateTab,
  onOpenSnapModal,
  onOpenPortfolioManager,
}: OverviewViewProps) {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('6M');
  const triggeredAlerts = evaluatedAlerts.filter((a) => a.triggered);

  const consolidated = useMemo(
    () => computeConsolidatedPortfolioTotals(portfolioMetrics),
    [portfolioMetrics],
  );

  const totalWithCash = Math.max(1, summary.totalWealthInclCash);
  const psxSharePct = (summary.psxMarketValue / totalWithCash) * 100;
  const fundsSharePct = (summary.fundsTotalValue / totalWithCash) * 100;
  const cashSharePct = (summary.freeCash / totalWithCash) * 100;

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
        indices,
      ),
    [holdings, funds, universeMap, kmi30IndexPoints, timeframe, indices],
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
    const total = Math.max(1, summary.totalWealthInclCash);

    const raw = [
      { label: 'PSX Shariah Equities', value: summary.psxMarketValue, color: CHART_HEX_PALETTE[0] },
      { label: 'PQFT Low-Risk Fund', value: pqftVal, color: CHART_HEX_PALETTE[2] },
      { label: 'Mahaana VPS & Funds', value: mahaanaVal, color: CHART_HEX_PALETTE[3] },
      { label: 'Free Cash Reserve', value: summary.freeCash, color: CHART_HEX_PALETTE[4] },
    ];
    if (otherFundsVal > 0) {
      raw.push({ label: 'Other Shariah AMCs', value: otherFundsVal, color: CHART_HEX_PALETTE[5] });
    }
    return raw
      .filter((r) => r.value > 0)
      .map((r) => ({
        ...r,
        pct: Number(((r.value / total) * 100).toFixed(1)),
      }));
  }, [funds, summary.psxMarketValue, summary.freeCash, summary.totalWealthInclCash]);

  return (
    <div className="space-y-6">
      {/* Consolidated All Portfolios & Full Free Cash Dashboard */}
      <section
        aria-label="All Portfolios and Free Cash Overview"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                All Portfolios &amp; Full Free Cash Summary
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Consolidated overview across {portfolioMetrics.length} account
              {portfolioMetrics.length === 1 ? '' : 's'} (Long-Term, Trading / Swing, Retirement)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Combined Wealth (All Accounts)
              </div>
              <div
                data-testid="consolidated-total-wealth"
                className="text-lg font-semibold text-slate-900 font-mono tabular-nums"
              >
                {formatPkr(consolidated.totalWealthAllPortfolios)}
              </div>
            </div>

            <div className="pl-4 border-l border-slate-200">
              <div className="text-[11px] font-medium text-emerald-800">
                Full Free Cash (All Portfolios)
              </div>
              <div
                data-testid="consolidated-full-free-cash"
                className="text-lg font-semibold text-emerald-800 font-mono tabular-nums"
              >
                {formatPkr(consolidated.totalFreeCashAllPortfolios)}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenPortfolioManager}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap"
            >
              <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Accounts &amp; Cash</span>
            </button>
          </div>
        </div>

        {/* Strategy Subtotals + Clickable Account Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {portfolioMetrics.map((m) => {
            const isSelected = m.portfolio.id === activePortfolioId;
            return (
              <button
                key={m.portfolio.id}
                type="button"
                onClick={() => onSelectPortfolio(m.portfolio.id)}
                className={`text-left rounded-xl p-4 border transition-colors flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-500/30'
                    : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">
                      {m.portfolio.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[11px] font-medium border px-2 py-0.5 rounded ${
                          STRATEGY_BADGE_CLASSES[m.strategyType]
                        }`}
                      >
                        {STRATEGY_TYPE_LABELS[m.strategyType]}
                      </span>
                      {isSelected && (
                        <span className="text-[11px] font-medium text-emerald-900 bg-emerald-100 px-1.5 py-0.5 rounded">
                          Viewing
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {formatPkr(m.totalValueWithCash)}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-medium">
                      Cash: {formatPkr(m.freeCash)}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums w-full">
                  <span>
                    PSX: {formatPkr(m.psxValue)} ({m.stockCount})
                  </span>
                  <span>
                    Funds: {formatPkr(m.fundsValue)} ({m.fundCount})
                  </span>
                </div>
              </button>
            );
          })}

          {/* Quick Create Account Card */}
          <button
            type="button"
            onClick={onOpenPortfolioManager}
            className="rounded-xl p-4 border border-dashed border-slate-300 text-slate-600 hover:border-emerald-600 hover:text-emerald-900 hover:bg-emerald-50/30 transition-colors flex flex-col items-center justify-center gap-1.5 min-h-[104px]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span className="text-xs font-medium">
              Add Long-Term / Trading / Swing Portfolio
            </span>
          </button>
        </div>
      </section>

      {/* Empty Active Portfolio Prompt */}
      {holdings.length === 0 && funds.length === 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {portfolioName} has {formatPkr(summary.freeCash)} Free Cash Ready
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Purchase PSX stocks for this account, add mutual funds, or upload an Investify.pk snapshot.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('holdings')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
            >
              Buy PSX Stock
            </button>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Upload Snapshot
            </button>
          </div>
        </section>
      )}

      {/* Pending Auto-Detected Dividends & Triggered Alerts */}
      {pendingDividendCount > 0 && (
        <section
          aria-label="Pending Dividend Confirmations"
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {pendingDividendCount} Auto-Detected PSX Dividend{pendingDividendCount > 1 ? 's' : ''} Pending Confirmation
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Matched with your held shares — confirm to add net payout to your dividend ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('dividends')}
            className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Confirm Dividends
          </button>
        </section>
      )}

      {triggeredAlerts.length > 0 && (
        <section
          aria-label="Triggered Portfolio Alerts"
          className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {triggeredAlerts.length} Price / Yield Alert{triggeredAlerts.length > 1 ? 's' : ''} Triggered
              </h3>
              <p className="text-xs text-slate-700 mt-0.5">
                {triggeredAlerts.map((t) => t.reason).join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('dividends')}
            className="px-3.5 py-2 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Review Alerts
          </button>
        </section>
      )}

      {/* Simplified 4-Card Active Portfolio KPI Strip */}
      <section
        aria-label="Portfolio Net Worth Summary"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Active Account Wealth ({portfolioName})
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.totalWealthInclCash)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            PSX {psxSharePct.toFixed(0)}% · Funds {fundsSharePct.toFixed(0)}% · Cash{' '}
            {cashSharePct.toFixed(0)}%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">PSX Shariah Equities</div>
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
              {formatPkr(summary.psxUnrealizedPnl)} ({summary.psxUnrealizedPnlPct.toFixed(1)}%)
              {realizedPnl !== 0 ? ` · Realized ${formatPkr(realizedPnl)}` : ''}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">PQFT &amp; Mahaana Funds</div>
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
              {formatPkr(summary.fundsPnl)} · {funds.length} accounts
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Free Cash &amp; Annual Net Dividends
          </div>
          <div className="text-2xl font-semibold text-emerald-800 font-mono tabular-nums">
            {formatPkr(summary.freeCash)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Est. Dividends: {formatPkr(summary.projectedAnnualDividendNet)} (
            {summary.portfolioDividendYieldPct.toFixed(1)}%)
          </div>
        </div>
      </section>

      {/* Charts Row: Multi-Index Performance vs KMI-30/KSE-100 + Wealth Mix Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <PerformanceComparisonChart
            series={performanceSeries}
            timeframe={timeframe}
            onChangeTimeframe={setTimeframe}
            kmi30IndexPoints={kmi30IndexPoints}
            kse100IndexPoints={kse100IndexPoints}
            indices={indices}
          />
        </section>

        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5 min-w-0">
          <DonutAllocationChart
            title="Wealth Allocation Mix"
            subtitle="Equities, Mutual Funds, VPS & Free Cash"
            centerLabel="Total Wealth"
            centerValue={formatPkr(summary.totalWealthInclCash)}
            slices={assetMixSlices}
            stacked
          />

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigateTab('rebalance')}
              className="font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-4 whitespace-nowrap"
            >
              Rebalance &amp; Deploy Cash
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('funds')}
              className="font-medium text-slate-700 hover:text-slate-900 underline underline-offset-4 whitespace-nowrap"
            >
              Funds Breakdown
            </button>
          </div>
        </section>
      </div>

      {/* Compact Sector Mix + Active Holdings Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Shariah Sectors</h3>
              <p className="text-xs text-slate-500">
                {shariahBreakdown.length} categories across {summary.distinctStockCount} stocks
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('rebalance')}
              className="text-xs font-medium text-emerald-800 hover:underline"
            >
              Diversify
            </button>
          </div>

          {shariahBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No PSX holdings yet in this portfolio.
            </p>
          ) : (
            <div className="space-y-3">
              <div
                className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100"
                role="img"
                aria-label="Shariah sector diversification stacked bar"
              >
                {shariahBreakdown.map((slice, idx) => (
                  <div
                    key={slice.category}
                    className={`${CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} h-full`}
                    style={{ width: `${Math.max(slice.weightPct, 1)}%` }}
                    title={`${slice.category}: ${slice.weightPct}%`}
                  />
                ))}
              </div>
              <div className="divide-y divide-slate-100">
                {shariahBreakdown.map((slice, idx) => (
                  <div
                    key={slice.category}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-sm shrink-0 ${
                          CATEGORY_COLORS[idx % CATEGORY_COLORS.length]
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-800 truncate">{slice.category}</span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0">
                      {slice.weightPct.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Holdings Snapshot ({portfolioName})
              </h3>
              <p className="text-xs text-slate-500">
                Live DPS PSX valuation · {holdings.length} stock{holdings.length === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('holdings')}
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap"
            >
              Buy / Sell / Edit Holdings
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Ticker</th>
                  <th className="py-2.5 px-3 text-right">Shares</th>
                  <th className="py-2.5 px-3 text-right">Live Price</th>
                  <th className="py-2.5 px-3 text-right">Current Value</th>
                  <th className="py-2.5 px-3 text-right">P&amp;L</th>
                  <th className="py-2.5 px-4 text-right">Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedHoldings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-xs text-slate-500">
                      No equities in {portfolioName}. Switch to Holdings or Screener to buy PSX stocks.
                    </td>
                  </tr>
                ) : (
                  sortedHoldings.map((h) => {
                    const quote = universeMap[h.symbol];
                    const weight =
                      summary.psxMarketValue > 0
                        ? (h.marketValue / summary.psxMarketValue) * 100
                        : 0;
                    return (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{h.symbol}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {h.shariahCategory}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {h.shares.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          <div>{h.livePrice.toFixed(2)}</div>
                          {quote && (
                            <div
                              className={`text-[11px] ${
                                quote.changePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {quote.changePct >= 0 ? '+' : ''}
                              {quote.changePct.toFixed(2)}%
                              {quote.oneYearChangePct !== undefined && (
                                <span className="ml-1">
                                  · 1Y {quote.oneYearChangePct >= 0 ? '+' : ''}
                                  {quote.oneYearChangePct.toFixed(0)}%
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatPkr(h.marketValue)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                            h.pnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {h.pnl >= 0 ? '+' : ''}
                          {h.pnlPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {weight.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
