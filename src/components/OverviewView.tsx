import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Flame,
  FolderKanban,
  HandCoins,
  Landmark,
  Plus,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { DEFAULT_PSX_INDICES } from '../data/kmi30Universe';
import type {
  ChartTimeframe,
  EvaluatedAlert,
  FundAccount,
  Kmi30Stock,
  LoanRecord,
  PersonalAsset,
  PortfolioAccount,
  PortfolioSummary,
  PsxHolding,
  PsxIndexCode,
  PsxIndexQuote,
  ShariahCategorySlice,
  WealthSettings,
} from '../types/portfolio';
import {
  computeAggregateFundsReturnMetrics,
  computeConsolidatedPortfolioTotals,
  computeDashboardSunburstData,
  computeDayPnlForHoldings,
  computeFireProjection,
  computeFullNetWorthSummary,
  computeSalaryExpenseBudget,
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
} from './PortfolioCharts';
import { STRATEGY_BADGE_CLASSES, STRATEGY_TYPE_LABELS } from './PortfolioManagerModal';

export type DashboardNavigationTarget =
  | 'holdings'
  | 'screener'
  | 'rebalance'
  | 'funds'
  | 'assets'
  | 'dividends'
  | 'wealth_loans'
  | 'fire';

interface OverviewViewProps {
  portfolioName?: string;
  activePortfolioId: string;
  portfolioMetrics: PortfolioOverviewMetric[];
  allPortfolios?: PortfolioAccount[];
  allHoldings?: PsxHolding[];
  allFunds?: FundAccount[];
  personalAssets?: PersonalAsset[];
  goldTola24kPkr?: number;
  silverTolaPkr?: number;
  loans?: LoanRecord[];
  wealthSettings?: WealthSettings;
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
  onNavigateTab: (tab: DashboardNavigationTarget) => void;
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

const DEFAULT_OVERVIEW_WEALTH_SETTINGS: WealthSettings = {
  id: 'default',
  ownerId: 'demo',
  emergencyFundManual: 0,
  emergencyTargetMonths: 6,
  retirementFundManual: 0,
  monthlySalary: 350000,
  monthlyExpenses: 185000,
  extraMonthlyInvestment: 90000,
  currentAge: 32,
  retirementAge: 60,
  expectedAnnualReturnPct: 18,
  inflationPct: 10,
  safeWithdrawalPct: 4,
};

export function OverviewView({
  portfolioName = 'Main Long-Term Portfolio',
  activePortfolioId,
  portfolioMetrics,
  allPortfolios,
  allHoldings,
  allFunds,
  personalAssets = [],
  goldTola24kPkr,
  silverTolaPkr,
  loans = [],
  wealthSettings = DEFAULT_OVERVIEW_WEALTH_SETTINGS,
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
  const [heroGraphMode, setHeroGraphMode] = useState<'SUNBURST' | 'FULL_WEALTH' | 'HOLDING_MIX'>(
    'SUNBURST',
  );
  const [showCostVsValue, setShowCostVsValue] = useState(false);
  const [watchIndexCode, setWatchIndexCode] = useState<PsxIndexCode>('KMI30');

  const triggeredAlerts = evaluatedAlerts.filter((a) => a.triggered);

  const consolidated = useMemo(
    () => computeConsolidatedPortfolioTotals(portfolioMetrics),
    [portfolioMetrics],
  );

  const effectiveAllPortfolios = useMemo(
    () => allPortfolios ?? portfolioMetrics.map((m) => m.portfolio),
    [allPortfolios, portfolioMetrics],
  );

  const fullNetWorth = useMemo(
    () =>
      computeFullNetWorthSummary({
        allHoldings: allHoldings ?? holdings,
        allFunds: allFunds ?? funds,
        allPortfolios: effectiveAllPortfolios,
        universeMap,
        loans,
        wealthSettings,
        personalAssets,
        goldTola24kPkr,
        silverTolaPkr,
      }),
    [allHoldings, holdings, allFunds, funds, effectiveAllPortfolios, universeMap, loans, wealthSettings, personalAssets, goldTola24kPkr, silverTolaPkr],
  );

  const fireProjection = useMemo(
    () =>
      computeFireProjection({
        currentCorpus: Math.max(0, fullNetWorth.netWorth),
        monthlyExpenses: Math.max(10000, wealthSettings.monthlyExpenses || 185000),
        monthlyContribution: Math.max(0, wealthSettings.extraMonthlyInvestment || 0),
        annualReturnPct: wealthSettings.expectedAnnualReturnPct || 18,
        inflationPct: wealthSettings.inflationPct || 10,
        safeWithdrawalPct: wealthSettings.safeWithdrawalPct || 4,
        currentAge: wealthSettings.currentAge || 32,
      }),
    [fullNetWorth.netWorth, wealthSettings],
  );

  const expenseBudget = useMemo(
    () =>
      computeSalaryExpenseBudget({
        monthlySalary: wealthSettings.monthlySalary || 350000,
        actualMonthlyExpenses: wealthSettings.monthlyExpenses || 185000,
        currentEmergencyReserve: fullNetWorth.totalEmergencyReserve,
        targetEmergencyMonths: wealthSettings.emergencyTargetMonths || 6,
      }),
    [wealthSettings, fullNetWorth.totalEmergencyReserve],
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
      if (watchIndexCode === 'KMI30' || watchIndexCode === 'MZNPETF') {
        return s.indexMembership === 'KMI_30';
      }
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

  const fullWealthDonutSlices = useMemo(() => {
    const nonEmergencyMutual = Math.max(
      0,
      fullNetWorth.mutualFundsNonRetirement - fullNetWorth.liquidEmergencyFunds,
    );
    const raw = [
      { label: 'PSX Stocks', value: fullNetWorth.psxTotalAllPortfolios, color: CHART_HEX_PALETTE[0] },
      { label: 'MUFAP Growth/Bal', value: nonEmergencyMutual, color: CHART_HEX_PALETTE[2] },
      { label: 'MUFAP Liquid Funds', value: fullNetWorth.liquidEmergencyFunds, color: '#0d9488' },
      { label: 'Retirement / VPS', value: fullNetWorth.totalRetirementWealth, color: CHART_HEX_PALETTE[3] },
      { label: 'Gold & Silver', value: fullNetWorth.goldSilverTotal, color: '#d97706' },
      { label: 'Bank Cash', value: fullNetWorth.bankCashTotal, color: '#0284c7' },
      { label: 'CDNS & Prize Bonds', value: fullNetWorth.nationalSavingsPrizeBondsTotal, color: '#0891b2' },
      { label: 'Real Estate & Other', value: fullNetWorth.realEstateOtherTotal, color: '#6366f1' },
      { label: 'Emergency Cash', value: fullNetWorth.manualEmergencyCash, color: '#0ea5e9' },
      { label: 'Free Cash', value: fullNetWorth.freeCashAllPortfolios, color: CHART_HEX_PALETTE[4] },
      { label: 'Loans Given (+)', value: fullNetWorth.loansGivenActive, color: '#10b981' },
    ].filter((r) => r.value > 0);
    const total = Math.max(
      1,
      raw.reduce((s, item) => s + item.value, 0),
    );
    return raw.map((r) => ({
      ...r,
      pct: Number(((r.value / total) * 100).toFixed(1)),
    }));
  }, [fullNetWorth]);

  const wealthPillarsBars = useMemo(() => {
    const items = [
      {
        id: 'psx',
        label: 'PSX Stocks',
        value: fullNetWorth.psxTotalAllPortfolios,
        sub: `${effectiveAllPortfolios.length} portfolio${effectiveAllPortfolios.length === 1 ? '' : 's'}`,
        colorClass: 'bg-emerald-700',
        badgeText: 'Equities',
        target: 'holdings' as DashboardNavigationTarget,
      },
      {
        id: 'funds',
        label: 'Mutual Funds (MUFAP)',
        value: fullNetWorth.mutualFundsNonRetirement,
        sub:
          fullNetWorth.liquidEmergencyFunds > 0
            ? 'Live NAV · incl. liquid reserve'
            : 'Live NAV tracked',
        colorClass: 'bg-teal-600',
        badgeText: 'MUFAP',
        target: 'funds' as DashboardNavigationTarget,
      },
      {
        id: 'vps',
        label: 'Retirement & VPS',
        value: fullNetWorth.totalRetirementWealth,
        sub: 'VPS + Employer PF',
        colorClass: 'bg-indigo-600',
        badgeText: 'Pension',
        target: 'funds' as DashboardNavigationTarget,
      },
      {
        id: 'gold_silver',
        label: 'Gold & Silver Holdings',
        value: fullNetWorth.goldSilverTotal,
        sub: 'Live Sarafa rate tracked',
        colorClass: 'bg-amber-500',
        badgeText: 'Bullion',
        target: 'assets' as DashboardNavigationTarget,
      },
      {
        id: 'bank_cash',
        label: 'Bank Accounts, CDNS & Real Estate',
        value:
          fullNetWorth.bankCashTotal +
          fullNetWorth.nationalSavingsPrizeBondsTotal +
          fullNetWorth.realEstateOtherTotal,
        sub: 'Cash, Prize Bonds & Property',
        colorClass: 'bg-cyan-600',
        badgeText: 'Assets',
        target: 'assets' as DashboardNavigationTarget,
      },
      {
        id: 'emergency',
        label: 'Emergency Reserve',
        value: fullNetWorth.totalEmergencyReserve,
        sub:
          fullNetWorth.liquidEmergencyFunds > 0
            ? `${expenseBudget.emergencyCoverageMonths} mo cover (Cash + Liquid MF)`
            : `${expenseBudget.emergencyCoverageMonths} mo cover`,
        colorClass: 'bg-sky-600',
        badgeText: 'Liquid',
        target: 'wealth_loans' as DashboardNavigationTarget,
      },
      {
        id: 'cash',
        label: 'Free Cash Dry Powder',
        value: fullNetWorth.freeCashAllPortfolios,
        sub: 'Deployable cash',
        colorClass: 'bg-amber-600',
        badgeText: 'Cash',
        target: 'rebalance' as DashboardNavigationTarget,
      },
      {
        id: 'loans_given',
        label: 'Loans Given (+)',
        value: fullNetWorth.loansGivenActive,
        sub: 'Receivable balance',
        colorClass: 'bg-emerald-500',
        badgeText: 'Asset',
        target: 'wealth_loans' as DashboardNavigationTarget,
      },
      {
        id: 'loans_borrowed',
        label: 'Loans Borrowed (−)',
        value: fullNetWorth.loansBorrowedActive,
        sub: 'Repayment liability',
        colorClass: 'bg-rose-600',
        badgeText: 'Debt',
        target: 'wealth_loans' as DashboardNavigationTarget,
      },
    ];
    const maxVal = Math.max(100000, ...items.map((x) => x.value));
    return { items, maxVal };
  }, [fullNetWorth, effectiveAllPortfolios.length, expenseBudget.emergencyCoverageMonths]);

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
  const kmiAllPeriodPct = latestPerfPoint?.indexReturnsPct?.KMIALLSHR ?? 0;
  const mznpPeriodPct = latestPerfPoint?.indexReturnsPct?.MZNPETF ?? 0;
  const benchmarkGapPct = userPeriodReturnPct - kmi30PeriodPct;
  const aggregateFundMetrics = useMemo(() => computeAggregateFundsReturnMetrics(funds), [funds]);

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

  // Dynamically balance the All Portfolios card grid so no trailing dead space appears
  const totalTopCards = portfolioMetrics.length + 2; // portfolios + Add Card + Full Net Worth & FIRE Card
  const topGridColsClass =
    totalTopCards % 3 === 0
      ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
      : totalTopCards % 4 === 0
        ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4'
        : 'grid-cols-1 sm:grid-cols-2';

  const netLoans = fullNetWorth.loansGivenActive - fullNetWorth.loansBorrowedActive;

  return (
    <div className="space-y-6">
      {/* Consolidated All Portfolios & Full Free Cash Dashboard (Symmetric Grid - Zero Dead Space) */}
      <section
        aria-label="All Portfolios and Full Wealth Summary"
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
              Unified view across {portfolioMetrics.length} linked account
              {portfolioMetrics.length === 1 ? '' : 's'}, Emergency Reserve, Loans &amp; FIRE progress
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 sm:gap-5">
            <div className="flex flex-wrap items-center gap-4 sm:gap-5">
              <div>
                <div className="text-[11px] font-medium text-slate-500">
                  Total Net Worth (All Pillars)
                </div>
                <div
                  data-testid="consolidated-total-wealth"
                  className="text-lg font-semibold text-slate-900 font-mono tabular-nums"
                >
                  {formatPkr(fullNetWorth.netWorth)}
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
                <span>Manage Portfolios</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('fire')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <Flame className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>FIRE &amp; Calculators →</span>
              </button>
            </div>
          </div>
        </div>

        <div className={`grid ${topGridColsClass} gap-3`}>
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
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span
                        className={`font-medium border px-1.5 py-0.5 rounded whitespace-nowrap ${
                          STRATEGY_BADGE_CLASSES[m.strategyType]
                        }`}
                      >
                        {STRATEGY_TYPE_LABELS[m.strategyType]}
                      </span>
                      {isSelected && (
                        <span className="font-medium text-emerald-900 whitespace-nowrap">
                          · Active
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0 whitespace-nowrap">
                    <div className="text-sm font-semibold text-slate-900">
                      {formatPkr(m.totalValueWithCash)}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-medium">
                      Cash: {formatPkr(m.freeCash)}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-slate-600 font-mono tabular-nums w-full">
                  <span className="whitespace-nowrap">
                    PSX: {formatPkr(m.psxValue)} ({m.stockCount})
                  </span>
                  <span className="whitespace-nowrap">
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
            <span className="text-xs font-medium text-center">
              Add Long-Term / Trading / Swing Portfolio
            </span>
          </button>

          {/* Permanent Full Personal Position & FIRE Summary Card fills trailing column cleanly */}
          <div
            data-testid="top-full-wealth-summary-card"
            className="rounded-xl p-4 border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  Reserves, Loans &amp; FIRE Goal
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  Emergency {expenseBudget.emergencyCoverageMonths} mo ·{' '}
                  {fireProjection.yearsToFire !== null
                    ? `FIRE in ${fireProjection.yearsToFire} yrs`
                    : 'Track FIRE corpus'}
                </div>
              </div>
              <span className="text-xs font-bold font-mono tabular-nums text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                {fireProjection.progressPct.toFixed(1)}% FIRE
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-700 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(2, fireProjection.progressPct))}%` }}
                />
              </div>
              <div className="pt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-slate-700">
                <span className="whitespace-nowrap">
                  Emergency: {formatPkr(fullNetWorth.totalEmergencyReserve)}
                </span>
                <span
                  className={`whitespace-nowrap ${
                    netLoans >= 0 ? 'text-emerald-800' : 'text-rose-700'
                  }`}
                >
                  Net Loans: {netLoans >= 0 ? '+' : ''}
                  {formatPkr(netLoans)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ONE UNIFIED EXECUTIVE HERO CARD: Left Performance Details + Right Sector & Constituent Sunburst / Full Wealth Graph */}
      <section
        data-testid="unified-hero-card"
        aria-label="Unified Portfolio & Graphic Overview"
        className="bg-white border border-slate-200 rounded-xl p-6"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left Panel: Crisp Portfolio Metrics & Benchmark Comparison */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="hero-portfolio-select"
                    className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 whitespace-nowrap"
                  >
                    Current Market Value
                  </label>
                  <select
                    id="hero-portfolio-select"
                    data-testid="hero-portfolio-select"
                    aria-label="Active Portfolio"
                    value={activePortfolioId}
                    onChange={(e) => onSelectPortfolio(e.target.value)}
                    className="h-7 px-2 text-xs font-semibold text-emerald-950 bg-emerald-50/70 border border-emerald-200 rounded-md max-w-[230px] truncate focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  >
                    {portfolioMetrics.map((m) => (
                      <option key={m.portfolio.id} value={m.portfolio.id}>
                        {m.portfolio.name} ({formatPkr(m.totalValueWithCash)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-2xl sm:text-3xl font-bold text-emerald-900 font-mono tabular-nums mt-1">
                  {formatPkr(dayMetrics.marketValue)}
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {holdings.length} PSX holdings · Incl. Funds &amp; Cash:{' '}
                  <strong className="font-mono text-slate-900 whitespace-nowrap">
                    {formatPkr(summary.totalWealthInclCash)}
                  </strong>
                </div>
              </div>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-xs shrink-0 whitespace-nowrap">
                <button
                  type="button"
                  data-testid="hero-pnl-holdings-btn"
                  onClick={() => setHeroPnlMode('HOLDINGS')}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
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
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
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
                <div className="text-xs text-slate-500">Invested capital (PSX)</div>
              </div>
            </div>

            {/* Performance vs Benchmark Strip */}
            <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-900 tracking-wide uppercase text-[11px]">
                Vs Benchmark ({timeframe})
              </span>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
                <span
                  className={
                    userPeriodReturnPct >= 0
                      ? 'text-emerald-700 font-semibold'
                      : 'text-red-700 font-semibold'
                  }
                >
                  You {userPeriodReturnPct >= 0 ? '+' : ''}
                  {userPeriodReturnPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">vs</span>
                <span className="text-sky-700 font-medium">
                  KMI-30 {kmi30PeriodPct >= 0 ? '+' : ''}
                  {kmi30PeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-amber-700 font-medium">
                  PSX-100 {kse100PeriodPct >= 0 ? '+' : ''}
                  {kse100PeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-indigo-700 font-medium">
                  KMIALL {kmiAllPeriodPct >= 0 ? '+' : ''}
                  {kmiAllPeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-teal-700 font-medium">
                  MZNP {mznpPeriodPct >= 0 ? '+' : ''}
                  {mznpPeriodPct.toFixed(2)}%
                </span>
                <span className="text-slate-400">·</span>
                <span
                  className={
                    benchmarkGapPct >= 0
                      ? 'text-emerald-800 font-semibold'
                      : 'text-red-700 font-semibold'
                  }
                >
                  {benchmarkGapPct >= 0
                    ? `+${benchmarkGapPct.toFixed(1)}% alpha`
                    : `Trailing ${Math.abs(benchmarkGapPct).toFixed(1)}%`}
                </span>
              </div>
            </div>

            {/* Quick Action Bar */}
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
                  Rebalance Plan
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('funds')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Mutual &amp; VPS Funds
                </button>
              </div>
              <button
                type="button"
                data-testid="toggle-cost-vs-value-btn"
                onClick={() => setShowCostVsValue((prev) => !prev)}
                className="px-3 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
              >
                {showCostVsValue ? 'Show Graphic View' : 'Cost vs Value Breakdown'}
              </button>
            </div>
          </div>

          {/* Right Panel: Interactive Two-Ring Sunburst Map (Default) + Full Wealth / Holdings Donut Switcher */}
          <div className="lg:col-span-6 lg:pl-6 lg:border-l lg:border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
                  {showCostVsValue
                    ? 'Cost vs Market Value'
                    : heroGraphMode === 'SUNBURST'
                      ? 'Sector & Stock Performance Sunburst'
                      : heroGraphMode === 'FULL_WEALTH'
                        ? 'Full Wealth Allocation Mix'
                        : 'PSX Holdings Concentration'}
                </div>
              </div>

              {!showCostVsValue && (
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      { id: 'SUNBURST', label: 'Sunburst Map' },
                      { id: 'FULL_WEALTH', label: 'Full Wealth' },
                      { id: 'HOLDING_MIX', label: 'Holdings' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`hero-graph-tab-${t.id}`}
                      onClick={() => setHeroGraphMode(t.id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        heroGraphMode === t.id
                          ? 'bg-emerald-800 text-white'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showCostVsValue ? (
              <div
                data-testid="cost-vs-value-breakdown"
                className="space-y-2 max-h-[300px] overflow-y-auto pr-1"
              >
                {sortedHoldings.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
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
                        <div
                          className={
                            h.pnl >= 0 ? 'text-emerald-700 text-[11px]' : 'text-red-700 text-[11px]'
                          }
                        >
                          {h.pnl >= 0 ? '+' : ''}
                          {formatPkr(h.pnl)} ({h.pnlPct.toFixed(1)}%)
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : heroGraphMode === 'SUNBURST' ? (
              <SectorSunburstChart
                sectors={sunburstSectors}
                totalValue={dayMetrics.marketValue}
                centerLabel={watchIndexCode}
                centerPct={dayMetrics.dayPnlPct}
              />
            ) : heroGraphMode === 'FULL_WEALTH' ? (
              <DonutAllocationChart
                title=""
                centerLabel="Gross Assets"
                centerValue={formatPkr(fullNetWorth.grossAssets)}
                slices={fullWealthDonutSlices}
              />
            ) : holdingDonutSlices.length > 0 ? (
              <DonutAllocationChart
                title=""
                centerLabel="HOLDINGS"
                centerValue={String(holdings.length)}
                slices={holdingDonutSlices}
              />
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                No holdings in {portfolioName} yet.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Common Full Financial Plan Graphics: Stocks, Funds, VPS, Emergency Reserve, Loans & FIRE */}
      <section
        data-testid="unified-wealth-pillars-graphics"
        aria-label="Full Financial Plan Graphics"
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Full Financial Overview — Stocks, Mutual Funds, VPS, Emergency Reserve, Loans &amp; FIRE
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time consolidated breakdown across all accounts, MUFAP NAVs, liabilities, and financial independence targets
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigateTab('wealth_loans')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              <HandCoins className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Emergency &amp; Loans Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('fire')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
            >
              <Flame className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Open Financial Calculators</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left 7 cols: Horizontal Pillar Bars for every asset/liability */}
          <div className="lg:col-span-7 space-y-3 bg-slate-50/60 border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 pb-1 border-b border-slate-200">
              <span>All Wealth Pillars (PKR)</span>
              <span className="font-mono tabular-nums text-emerald-900">
                Net Worth: {formatPkr(fullNetWorth.netWorth)}
              </span>
            </div>

            <div className="space-y-2.5">
              {wealthPillarsBars.items.map((item) => {
                const widthPct =
                  item.value > 0 ? Math.max(4, (item.value / wealthPillarsBars.maxVal) * 100) : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigateTab(item.target)}
                    className="w-full text-left group rounded-lg px-2 py-1.5 hover:bg-white transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-slate-900 group-hover:text-emerald-800 truncate">
                          {item.label}
                        </span>
                        <span className="text-[11px] text-slate-500 hidden sm:inline">
                          · {item.sub}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                        {item.id === 'loans_borrowed' && item.value > 0 ? '−' : ''}
                        {formatPkr(item.value)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${item.colorClass}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right 5 cols: FIRE Progress, Emergency Coverage & Monthly Surplus Cards */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-3">
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-950">
                  <Flame className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  <span>FIRE Independence Progress</span>
                </div>
                <span className="text-xs font-bold font-mono tabular-nums text-emerald-900">
                  {fireProjection.progressPct.toFixed(1)}%
                </span>
              </div>

              <div className="h-3 w-full rounded-full bg-white border border-emerald-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-700 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(3, fireProjection.progressPct))}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-0.5">
                <div>
                  <div className="text-[11px] text-slate-500 font-sans">Target FIRE Corpus</div>
                  <div className="font-semibold text-slate-900">
                    {formatPkr(fireProjection.fireNumber)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500 font-sans">Projected Timeline</div>
                  <div className="font-semibold text-emerald-900">
                    {fireProjection.yearsToFire !== null
                      ? `${fireProjection.yearsToFire} yrs (Age ${fireProjection.fireAge})`
                      : '35+ yrs'}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/50 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-900">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                  <span>Emergency Reserve</span>
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-sky-950">
                  {formatPkr(fullNetWorth.totalEmergencyReserve)}
                </div>
                <div className="text-[11px] text-sky-800">
                  {expenseBudget.emergencyCoverageMonths} / {wealthSettings.emergencyTargetMonths} mo cover
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900">
                  <Landmark className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                  <span>VPS &amp; Pension</span>
                </div>
                <div className="text-base font-bold font-mono tabular-nums text-indigo-950">
                  {formatPkr(fullNetWorth.totalRetirementWealth)}
                </div>
                <div className="text-[11px] text-indigo-800">
                  Savings rate: {expenseBudget.actualSavingsRatePct.toFixed(0)}%
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Loans Receivable / Payable</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  +{formatPkr(fullNetWorth.loansGivenActive)} / −
                  {formatPkr(fullNetWorth.loansBorrowedActive)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('wealth_loans')}
                className="px-2.5 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 shrink-0"
              >
                Update Loans
              </button>
            </div>
          </div>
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
              Purchase PSX stocks for this account, add mutual funds, or upload a portfolio snapshot.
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

      {/* Active Account KPI Strip */}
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
          <div className="text-xs font-medium text-slate-500">Mutual &amp; Retirement Funds</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(summary.fundsTotalValue)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums flex items-center gap-1 ${
              summary.fundsPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {summary.fundsPnl >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {summary.fundsPnl >= 0 ? '+' : ''}
              {formatPkr(summary.fundsPnl)} ({aggregateFundMetrics.consolidatedReturnPct >= 0 ? '+' : ''}
              {aggregateFundMetrics.consolidatedReturnPct.toFixed(1)}% total ·{' '}
              {aggregateFundMetrics.annualizedReturnPct >= 0 ? '+' : ''}
              {aggregateFundMetrics.annualizedReturnPct.toFixed(1)}%/yr)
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

      {/* Benchmark Comparison Graph + PSX Index Watch Paired Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <PerformanceComparisonChart
            series={performanceSeries}
            timeframe={timeframe}
            onChangeTimeframe={setTimeframe}
            kmi30IndexPoints={kmi30IndexPoints}
            kse100IndexPoints={kse100IndexPoints}
            indices={indices}
          />
        </section>

        <section
          data-testid="sarmaya-index-watch"
          aria-label="PSX Index Watch"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4"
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
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors ${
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
                <div className="text-lg font-bold text-slate-900">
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
              </strong>{' '}
              and universe P/E of{' '}
              <strong className="font-mono text-slate-900">
                {universeSummaryStats.avgPe.toFixed(2)}x
              </strong>
              .
            </p>

            {/* Returns Strip: 1D 1W 1M 3M 1Y YTD */}
            <div>
              <div className="text-xs font-semibold text-slate-800 mb-2">Index Returns</div>
              <div className="grid grid-cols-3 gap-2">
                {watchHorizonReturns.map((r) => (
                  <div
                    key={r.label}
                    className={`rounded-lg p-2 border ${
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

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Prev Close</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {(
                  selectedWatchIndex.points /
                  Math.max(0.5, 1 + selectedWatchIndex.changePct / 100)
                ).toLocaleString(undefined, {
                  maximumFractionDigits: selectedWatchIndex.points < 500 ? 2 : 0,
                })}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Tracked Vol</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {universeSummaryStats.totalVolumeMln.toFixed(1)}M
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
      </div>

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
