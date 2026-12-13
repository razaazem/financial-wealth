import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  FolderKanban,
  Plus,
  Wallet,
} from 'lucide-react';
import { DEFAULT_PSX_INDICES } from '../data/kmi30Universe';
import type {
  ChartTimeframe,
  EvaluatedAlert,
  FundAccount,
  Kmi30Stock,
  PortfolioSummary,
  PsxHolding,
  PsxIndexCode,
  PsxIndexQuote,
  ShariahCategorySlice,
} from '../types/portfolio';
import {
  computeConsolidatedPortfolioTotals,
  computeDashboardSunburstData,
  computeDayPnlForHoldings,
  formatPkr,
  generatePortfolioPerformanceSeries,
  type PortfolioOverviewMetric,
} from '../utils/portfolioMath';
import {
  AllocationVerticalBarChart,
  CapitalGainBarChart,
  CHART_HEX_PALETTE,
  DonutAllocationChart,
  PerformanceComparisonChart,
  SectorSunburstChart,
  StockSparklineSvg,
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
  onNavigateTab: (
    tab: 'holdings' | 'screener' | 'rebalance' | 'funds' | 'dividends' | 'wealth',
  ) => void;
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
  const [heroPnlMode, setHeroPnlMode] = useState<'HOLDINGS' | 'WITH_REALIZED'>('HOLDINGS');
  const [heroAllocationTab, setHeroAllocationTab] = useState<'HOLDING' | 'SECTOR' | 'SHARIAH'>(
    'HOLDING',
  );
  const [showCostVsValue, setShowCostVsValue] = useState(false);
  const [watchIndexCode, setWatchIndexCode] = useState<PsxIndexCode>('KMI30');

  const triggeredAlerts = evaluatedAlerts.filter((a) => a.triggered);

  const consolidated = useMemo(
    () => computeConsolidatedPortfolioTotals(portfolioMetrics),
    [portfolioMetrics],
  );

  const dayMetrics = useMemo(
    () => computeDayPnlForHoldings(holdings, universeMap),
    [holdings, universeMap],
  );

  const sunburstSectors = useMemo(
    () => computeDashboardSunburstData(holdings, universeMap),
    [holdings, universeMap],
  );

  const totalWithCash = Math.max(1, summary.totalWealthInclCash);
  const psxSharePct = (summary.psxMarketValue / totalWithCash) * 100;
  const fundsSharePct = (summary.fundsTotalValue / totalWithCash) * 100;
  const cashSharePct = (summary.freeCash / totalWithCash) * 100;

  const sortedHoldings = useMemo(
    () =>
      [...holdings]
        .map((h) => {
          const quote = universeMap[h.symbol];
          const livePrice = quote?.price ?? h.currentPrice;
          const marketValue = h.shares * livePrice;
          const costBasis = h.shares * h.avgCost;
          const pnl = marketValue - costBasis;
          const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
          const weightPct =
            summary.psxMarketValue > 0 ? (marketValue / summary.psxMarketValue) * 100 : 0;
          const pe = quote?.ratios.peRatio ?? 0;
          const eps = quote?.ratios.eps ?? 0;
          const earningsYieldPct = pe > 0 ? 100 / pe : 0;
          const marketCapBln = quote?.ratios.marketCapBln ?? 0;
          return {
            ...h,
            quote,
            livePrice,
            marketValue,
            costBasis,
            pnl,
            pnlPct,
            weightPct,
            pe,
            eps,
            earningsYieldPct,
            marketCapBln,
          };
        })
        .sort((a, b) => b.marketValue - a.marketValue),
    [holdings, universeMap, summary.psxMarketValue],
  );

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

  const effectiveIndices = indices && indices.length > 0 ? indices : DEFAULT_PSX_INDICES;
  const selectedWatchIndex =
    effectiveIndices.find((idx) => idx.code === watchIndexCode) ?? effectiveIndices[0];

  const universeSummaryStats = useMemo(() => {
    const stocks = Object.values(universeMap);
    const matching = stocks.filter((s) => {
      if (watchIndexCode === 'KMI30') return s.indexMembership === 'KMI_30';
      if (watchIndexCode === 'KSE100') {
        return s.indexMembership === 'KMI_30' || s.indexMembership === 'KSE_100_SHARIAH';
      }
      return true;
    });
    const pool = matching.length > 0 ? matching : stocks;
    let totalMcap = 0;
    let totalVol = 0;
    let weightedPeSum = 0;
    let weightedDivSum = 0;
    let peMcapSum = 0;
    for (const s of pool) {
      const mcap = Math.max(0, s.ratios.marketCapBln);
      totalMcap += mcap;
      totalVol += Math.max(0, s.volume);
      if (s.ratios.peRatio > 0 && s.ratios.peRatio < 80) {
        weightedPeSum += s.ratios.peRatio * Math.max(1, mcap);
        peMcapSum += Math.max(1, mcap);
      }
      weightedDivSum += s.ratios.dividendYieldPct * Math.max(1, mcap);
    }
    const avgPe = peMcapSum > 0 ? weightedPeSum / peMcapSum : 7.8;
    const avgDiv = totalMcap > 0 ? weightedDivSum / totalMcap : 6.1;
    return {
      constituentCount: pool.length,
      totalMarketCapTln: totalMcap / 1000,
      totalVolumeMln: totalVol / 1_000_000,
      avgPe,
      avgDiv,
    };
  }, [universeMap, watchIndexCode]);

  const watchHorizonReturns = useMemo(() => {
    const d1 = selectedWatchIndex?.changePct ?? 0;
    const ytd = selectedWatchIndex?.ytdReturnPct ?? 0;
    return [
      { label: '1D', val: d1 },
      { label: '1W', val: Number((d1 * 2.1 + ytd * 0.04).toFixed(2)) },
      { label: '1M', val: Number((ytd * 0.14 + d1 * 0.9).toFixed(2)) },
      { label: '3M', val: Number((ytd * 0.34).toFixed(2)) },
      { label: '1Y', val: Number((ytd * 1.08).toFixed(2)) },
      { label: 'YTD', val: Number(ytd.toFixed(2)) },
    ];
  }, [selectedWatchIndex]);

  const holdingDonutSlices = useMemo(() => {
    if (sortedHoldings.length === 0) return [];
    const top = sortedHoldings.slice(0, 6);
    const rest = sortedHoldings.slice(6);
    const total = Math.max(1, summary.psxMarketValue);
    const slices = top.map((h, i) => ({
      label: h.symbol,
      value: h.marketValue,
      pct: Number(((h.marketValue / total) * 100).toFixed(1)),
      color: CHART_HEX_PALETTE[i % CHART_HEX_PALETTE.length],
    }));
    if (rest.length > 0) {
      const restVal = rest.reduce((s, r) => s + r.marketValue, 0);
      slices.push({
        label: `+${rest.length} More`,
        value: restVal,
        pct: Number(((restVal / total) * 100).toFixed(1)),
        color: '#94a3b8',
      });
    }
    return slices;
  }, [sortedHoldings, summary.psxMarketValue]);

  const sectorDonutSlices = useMemo(
    () =>
      shariahBreakdown.slice(0, 7).map((s, idx) => ({
        label: s.category,
        value: s.marketValue,
        pct: Number(s.weightPct.toFixed(1)),
        color: CHART_HEX_PALETTE[idx % CHART_HEX_PALETTE.length],
      })),
    [shariahBreakdown],
  );

  const shariahAssetSlices = useMemo(() => {
    const kmi30Val = sortedHoldings
      .filter((h) => h.quote?.indexMembership === 'KMI_30' || h.isKmi30)
      .reduce((s, h) => s + h.marketValue, 0);
    const otherShariahVal = Math.max(0, summary.psxMarketValue - kmi30Val);
    const total = Math.max(1, summary.totalWealthInclCash);
    const items = [
      { label: 'KMI-30 Equities', value: kmi30Val, color: CHART_HEX_PALETTE[0] },
      { label: 'Other PSX Shariah', value: otherShariahVal, color: CHART_HEX_PALETTE[1] },
      { label: 'Islamic Mutual & VPS', value: summary.fundsTotalValue, color: CHART_HEX_PALETTE[2] },
      { label: 'Free Cash Reserve', value: summary.freeCash, color: CHART_HEX_PALETTE[4] },
    ];
    return items
      .filter((x) => x.value > 0)
      .map((x) => ({
        ...x,
        pct: Number(((x.value / total) * 100).toFixed(1)),
      }));
  }, [sortedHoldings, summary]);

  const heroDonutSlices =
    heroAllocationTab === 'HOLDING'
      ? holdingDonutSlices
      : heroAllocationTab === 'SECTOR'
        ? sectorDonutSlices
        : shariahAssetSlices;

  const heroCenterLabel =
    heroAllocationTab === 'HOLDING'
      ? 'HOLDINGS'
      : heroAllocationTab === 'SECTOR'
        ? 'SECTORS'
        : 'SHARIAH MIX';
  const heroCenterVal =
    heroAllocationTab === 'HOLDING'
      ? String(holdings.length)
      : heroAllocationTab === 'SECTOR'
        ? String(shariahBreakdown.length)
        : formatPkr(summary.totalWealthInclCash);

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

  const displayedTotalPnl =
    heroPnlMode === 'WITH_REALIZED'
      ? dayMetrics.totalPnl + realizedPnl
      : dayMetrics.totalPnl;
  const displayedTotalPnlPct =
    dayMetrics.costBasis > 0 ? (displayedTotalPnl / dayMetrics.costBasis) * 100 : 0;

  const latestPerfPoint = performanceSeries[performanceSeries.length - 1];
  const userPeriodReturnPct = latestPerfPoint?.portfolioReturnPct ?? displayedTotalPnlPct;
  const kmi30PeriodPct =
    latestPerfPoint?.indexReturnsPct?.KMI30 ?? selectedWatchIndex?.ytdReturnPct ?? 0;
  const kse100PeriodPct = latestPerfPoint?.indexReturnsPct?.KSE100 ?? 0;
  const benchmarkGapPct = userPeriodReturnPct - kmi30PeriodPct;

  const sectorBarItems = useMemo(
    () =>
      shariahBreakdown.slice(0, 7).map((s) => ({
        label: s.category.split(' ')[0],
        value: s.marketValue,
        count: s.stockCount,
      })),
    [shariahBreakdown],
  );

  const capitalGainItems = useMemo(
    () =>
      [...sortedHoldings]
        .sort((a, b) => b.pnlPct - a.pnlPct)
        .map((h) => ({
          symbol: h.symbol,
          gainPct: h.pnlPct,
          gainPkr: h.pnl,
        })),
    [sortedHoldings],
  );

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

          <div className="flex flex-wrap items-center justify-between gap-4 sm:gap-5">
            <div className="flex flex-wrap items-center gap-4 sm:gap-5">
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
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenPortfolioManager}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap"
              >
                <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit Accounts &amp; Cash</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('wealth')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <span>Full Wealth, Loans &amp; FIRE →</span>
              </button>
            </div>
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
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className={`font-medium border px-2 py-0.5 rounded ${
                          STRATEGY_BADGE_CLASSES[m.strategyType]
                        }`}
                      >
                        {STRATEGY_TYPE_LABELS[m.strategyType]}
                      </span>
                      {isSelected && (
                        <span className="font-medium text-emerald-900">· Active</span>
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

      {/* Investify-Style Portfolio Hero Summary Card */}
      <section
        data-testid="investify-hero-card"
        aria-label="Investify Style Portfolio Summary"
        className="bg-white border border-slate-200 rounded-xl p-6"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Hero Metrics */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
                  Current Market Value ({portfolioName})
                </div>
                <div className="text-3xl sm:text-4xl font-bold text-emerald-900 font-mono tabular-nums mt-1">
                  {formatPkr(dayMetrics.marketValue)}
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {portfolioName} · {holdings.length} PSX holdings · Total incl. Funds &amp; Cash:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatPkr(summary.totalWealthInclCash)}
                  </strong>
                </div>
              </div>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-xs">
                <button
                  type="button"
                  data-testid="hero-pnl-holdings-btn"
                  onClick={() => setHeroPnlMode('HOLDINGS')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    heroPnlMode === 'HOLDINGS'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Holdings
                </button>
                <button
                  type="button"
                  data-testid="hero-pnl-realized-btn"
                  onClick={() => setHeroPnlMode('WITH_REALIZED')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    heroPnlMode === 'WITH_REALIZED'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  + Realised
                </button>
              </div>
            </div>

            {/* Day P&L | Total P&L | Total Cost */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50">
              <div className="p-4 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Day&apos;s P&amp;L
                </div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    dayMetrics.dayPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {dayMetrics.dayPnl >= 0 ? '+' : ''}
                  {formatPkr(dayMetrics.dayPnl)}
                </div>
                <div
                  className={`text-xs font-mono tabular-nums font-medium ${
                    dayMetrics.dayPnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {dayMetrics.dayPnlPct >= 0 ? '+' : ''}
                  {dayMetrics.dayPnlPct.toFixed(2)}% today
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {heroPnlMode === 'WITH_REALIZED' ? 'Total P&L (Incl. Realised)' : 'Total P&L'}
                </div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    displayedTotalPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {displayedTotalPnl >= 0 ? '+' : ''}
                  {formatPkr(displayedTotalPnl)}
                </div>
                <div
                  className={`text-xs font-mono tabular-nums font-medium ${
                    displayedTotalPnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {displayedTotalPnlPct >= 0 ? '+' : ''}
                  {displayedTotalPnlPct.toFixed(2)}% on cost
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Total Cost
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(dayMetrics.costBasis)}
                </div>
                <div className="text-xs text-slate-500">
                  Invested capital (PSX)
                </div>
              </div>
            </div>

            {/* Performance vs Benchmark Strip */}
            <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-emerald-900 tracking-wide uppercase text-[11px]">
                Performance vs Benchmark ({timeframe})
              </span>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                <span className={userPeriodReturnPct >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                  You {userPeriodReturnPct >= 0 ? '+' : ''}
                  {userPeriodReturnPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">vs</span>
                <span className="text-amber-700 font-medium">
                  KMI-30 {kmi30PeriodPct >= 0 ? '+' : ''}
                  {kmi30PeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-sky-700 font-medium">
                  KSE-100 {kse100PeriodPct >= 0 ? '+' : ''}
                  {kse100PeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span className={benchmarkGapPct >= 0 ? 'text-emerald-800 font-semibold' : 'text-red-700 font-semibold'}>
                  {benchmarkGapPct >= 0
                    ? `Outperforming by +${benchmarkGapPct.toFixed(1)}%`
                    : `Trailing by ${Math.abs(benchmarkGapPct).toFixed(1)}%`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateTab('holdings')}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
                >
                  Buy / Sell Trade
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rebalance')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Rebalance Portfolio
                </button>
              </div>
              <button
                type="button"
                data-testid="toggle-cost-vs-value-btn"
                onClick={() => setShowCostVsValue((prev) => !prev)}
                className="px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
              >
                {showCostVsValue ? 'Show % Allocation' : 'Cost vs Value Breakdown'}
              </button>
            </div>
          </div>

          {/* Right Allocation Switcher + Cost vs Value Breakdown */}
          <div className="lg:col-span-5 lg:pl-6 lg:border-l lg:border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
                Allocation
              </span>
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-xs">
                {(
                  [
                    { id: 'HOLDING', label: 'Holding' },
                    { id: 'SECTOR', label: 'Sector' },
                    { id: 'SHARIAH', label: 'Shariah' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`hero-alloc-tab-${t.id}`}
                    onClick={() => setHeroAllocationTab(t.id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      heroAllocationTab === t.id
                        ? 'bg-emerald-800 text-white'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {showCostVsValue ? (
              <div
                data-testid="cost-vs-value-breakdown"
                className="space-y-2 max-h-60 overflow-y-auto pr-1"
              >
                {sortedHoldings.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Add stocks to compare cost basis vs market value.
                  </p>
                ) : (
                  sortedHoldings.map((h) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{h.symbol}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Cost: {formatPkr(h.costBasis)}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="font-semibold text-slate-900">
                          {formatPkr(h.marketValue)}
                        </div>
                        <div className={h.pnl >= 0 ? 'text-emerald-700 text-[11px]' : 'text-red-700 text-[11px]'}>
                          {h.pnl >= 0 ? '+' : ''}
                          {formatPkr(h.pnl)} ({h.pnlPct.toFixed(1)}%)
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : heroDonutSlices.length > 0 ? (
              <DonutAllocationChart
                title=""
                centerLabel={heroCenterLabel}
                centerValue={heroCenterVal}
                slices={heroDonutSlices}
              />
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                No holdings in {portfolioName} yet.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Sarmaya-Style Index Watch + Two-Ring Sunburst Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          data-testid="sarmaya-index-watch"
          aria-label="Sarmaya Index Watch"
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {effectiveIndices.map((idx) => (
                  <button
                    key={idx.code}
                    type="button"
                    data-testid={`watch-index-${idx.code}`}
                    onClick={() => setWatchIndexCode(idx.code)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                      watchIndexCode === idx.code
                        ? 'bg-emerald-800 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {idx.code}
                  </button>
                ))}
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xl font-bold text-slate-900">
                  {selectedWatchIndex.points.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div
                  className={`text-xs font-medium ${
                    selectedWatchIndex.changePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {selectedWatchIndex.changePct >= 0 ? '+' : ''}
                  {selectedWatchIndex.changePct.toFixed(2)}% today
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {selectedWatchIndex.name} stands at{' '}
              <strong className="font-mono text-slate-900">
                {selectedWatchIndex.points.toLocaleString()}
              </strong>{' '}
              with YTD return of{' '}
              <strong className="font-mono text-emerald-800">
                {selectedWatchIndex.ytdReturnPct >= 0 ? '+' : ''}
                {selectedWatchIndex.ytdReturnPct.toFixed(2)}%
              </strong>
              .{' '}
              {watchIndexCode === 'KSE100' || watchIndexCode === 'ALLSHR'
                ? 'Tracked PSX universe cap is '
                : 'Tracked Shariah universe cap is '}
              <strong className="font-mono text-slate-900">
                PKR {universeSummaryStats.totalMarketCapTln.toFixed(2)}T
              </strong>{' '}
              with average P/E of{' '}
              <strong className="font-mono text-slate-900">
                {universeSummaryStats.avgPe.toFixed(2)}x
              </strong>{' '}
              and Dividend Yield of{' '}
              <strong className="font-mono text-emerald-800">
                {universeSummaryStats.avgDiv.toFixed(2)}%
              </strong>
              .
            </p>

            {/* Returns Strip: 1D 1W 1M 3M 1Y YTD */}
            <div>
              <div className="text-xs font-semibold text-slate-800 mb-2">Returns</div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {watchHorizonReturns.map((r) => (
                  <div
                    key={r.label}
                    className={`rounded-lg p-2.5 border ${
                      r.val >= 0
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50/70 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="text-[11px] font-medium opacity-80">{r.label}</div>
                    <div className="text-xs font-bold font-mono tabular-nums mt-0.5">
                      {r.val >= 0 ? '+' : ''}
                      {r.val.toFixed(2)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Index Summary Key Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Prev Close</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {(
                  selectedWatchIndex.points /
                  Math.max(0.5, 1 + selectedWatchIndex.changePct / 100)
                ).toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Tracked Vol</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {universeSummaryStats.totalVolumeMln.toFixed(1)}M
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Stocks</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {universeSummaryStats.constituentCount}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Universe P/E</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {universeSummaryStats.avgPe.toFixed(2)}x
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Div Yield</span>
              <span className="font-mono tabular-nums font-medium text-emerald-800">
                {universeSummaryStats.avgDiv.toFixed(2)}%
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Market Cap</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {universeSummaryStats.totalMarketCapTln.toFixed(2)}T
              </span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Shariah Sector &amp; Constituent Sunburst Map
            </h3>
            <p className="text-xs text-slate-500">
              Inner ring shows Shariah sectors; outer ring highlights stocks sized by weight &amp; colored by 1D move
            </p>
          </div>
          <SectorSunburstChart
            sectors={sunburstSectors}
            totalValue={dayMetrics.marketValue}
            centerLabel={watchIndexCode}
            centerPct={dayMetrics.dayPnlPct}
          />
        </section>
      </div>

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

      {/* Spreadsheet-Style Valuation Matrix + 3-Chart Portfolio Analytics Grid */}
      <section
        data-testid="spreadsheet-analytics-table"
        aria-label="Portfolio Valuation Matrix"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Equity Valuation &amp; Fundamental Analytics Matrix ({portfolioName})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live DPS PSX quotes, 1Y sparklines, capital gain, P/E, EPS, Earnings Yield %, and market cap
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('holdings')}
            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap"
          >
            Buy / Sell / Filter Holdings
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-3">Ticker</th>
                <th className="py-2.5 px-3">Company</th>
                <th className="py-2.5 px-3 text-right">Price</th>
                <th className="py-2.5 px-3 text-right">Shares</th>
                <th className="py-2.5 px-3 text-right">Avg Cost</th>
                <th className="py-2.5 px-3 text-center">1 Year</th>
                <th className="py-2.5 px-3 text-right">Current Value</th>
                <th className="py-2.5 px-3 text-right">Capital Gain</th>
                <th className="py-2.5 px-3 text-right">% Gain</th>
                <th className="py-2.5 px-3 text-right">P/E</th>
                <th className="py-2.5 px-3 text-right">EPS</th>
                <th className="py-2.5 px-3 text-right">Earn Yield</th>
                <th className="py-2.5 px-3 text-right">MCap (B)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedHoldings.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-8 px-4 text-center text-xs text-slate-500">
                    No equities in {portfolioName}. Go to Holdings or Screener to add PSX positions.
                  </td>
                </tr>
              ) : (
                sortedHoldings.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                      {h.symbol}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 truncate max-w-[160px]">
                      {h.quote?.name || h.name}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {h.livePrice.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {h.shares.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {h.avgCost.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <StockSparklineSvg
                        symbol={h.symbol}
                        oneYearChangePct={h.quote?.oneYearChangePct ?? h.pnlPct}
                        changePct={h.quote?.changePct ?? 0}
                      />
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
                      {formatPkr(h.pnl)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                        h.pnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {h.pnlPct >= 0 ? '+' : ''}
                      {h.pnlPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {h.pe > 0 ? `${h.pe.toFixed(1)}x` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {h.eps > 0 ? h.eps.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800">
                      {h.earningsYieldPct > 0 ? `${h.earningsYieldPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {h.marketCapBln > 0 ? h.marketCapBln.toFixed(1) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {sortedHoldings.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold font-mono tabular-nums text-slate-900">
                  <td colSpan={6} className="py-2.5 px-3">
                    Total PSX Equity Holdings ({sortedHoldings.length})
                  </td>
                  <td className="py-2.5 px-3 text-right">{formatPkr(dayMetrics.marketValue)}</td>
                  <td
                    className={`py-2.5 px-3 text-right ${
                      dayMetrics.totalPnl >= 0 ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {dayMetrics.totalPnl >= 0 ? '+' : ''}
                    {formatPkr(dayMetrics.totalPnl)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right ${
                      dayMetrics.totalPnlPct >= 0 ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {dayMetrics.totalPnlPct >= 0 ? '+' : ''}
                    {dayMetrics.totalPnlPct.toFixed(1)}%
                  </td>
                  <td colSpan={4} className="py-2.5 px-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* 3-Column Visual Analytics Grid (Donut, Sector Bar, Diverging Gain %) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          {holdingDonutSlices.length > 0 ? (
            <DonutAllocationChart
              title="Portfolio Allocation by Holding"
              subtitle="Top equity weights"
              centerLabel="PSX Value"
              centerValue={formatPkr(dayMetrics.marketValue)}
              slices={holdingDonutSlices}
            />
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              No equity holdings to chart.
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <AllocationVerticalBarChart
            title="Portfolio Allocation by Sector (PKR)"
            subtitle="Market value distribution across Shariah industries"
            bars={sectorBarItems}
          />
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <CapitalGainBarChart
            title="Capital Gain by Holding (%)"
            subtitle="Unrealized return spread vs cost basis"
            items={capitalGainItems}
          />
        </section>
      </div>

      {/* Compact Sector Summary */}
      {shariahBreakdown.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Shariah Sectors Weight Strip</h3>
              <p className="text-xs text-slate-500">
                {shariahBreakdown.length} categories across {summary.distinctStockCount} stocks
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('rebalance')}
              className="text-xs font-medium text-emerald-800 hover:underline"
            >
              Optimize Diversification →
            </button>
          </div>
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
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            {shariahBreakdown.map((slice, idx) => (
              <div key={slice.category} className="inline-flex items-center gap-1.5">
                <span
                  className={`w-2.5 h-2.5 rounded-sm shrink-0 ${
                    CATEGORY_COLORS[idx % CATEGORY_COLORS.length]
                  }`}
                  aria-hidden="true"
                />
                <span className="font-medium text-slate-800">{slice.category}</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {slice.weightPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
