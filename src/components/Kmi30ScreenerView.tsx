import { useMemo, useState } from 'react';
import { Check, ExternalLink, Plus, Search, ShieldCheck, X } from 'lucide-react';
import type { Kmi30Stock, PsxHolding } from '../types/portfolio';
import { SHARIAH_CATEGORIES } from '../data/kmi30Universe';
import {
  canAddNewStock,
  computePortfolioShariahAnalysis,
  formatPkr,
  isKmi30RulesPassed,
} from '../utils/portfolioMath';
import { StockSparklineSvg } from './PortfolioCharts';

interface Kmi30ScreenerViewProps {
  kmi30Universe: Kmi30Stock[];
  holdings: PsxHolding[];
  maxStockCap: number;
  onQuickAddStock: (stock: Kmi30Stock, shares: number, avgCost: number) => Promise<void>;
}

type SortKey =
  | 'DEFAULT'
  | 'ONE_YEAR_DESC'
  | 'CHANGE_DESC'
  | 'WEIGHT_DESC'
  | 'PE_ASC'
  | 'YIELD_DESC'
  | 'ROE_DESC'
  | 'DEBT_ASC'
  | 'PURIF_ASC';

type IndexFilter = 'ALL' | 'KMI_30' | 'KSE_100_SHARIAH' | 'KMI_ALL_SHARE';

export function Kmi30ScreenerView({
  kmi30Universe,
  holdings,
  maxStockCap,
  onQuickAddStock,
}: Kmi30ScreenerViewProps) {
  const [scopeMode, setScopeMode] = useState<'PORTFOLIO' | 'UNIVERSE'>(
    holdings.length > 0 ? 'PORTFOLIO' : 'UNIVERSE',
  );
  const [indexFilter, setIndexFilter] = useState<IndexFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('DEFAULT');
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [selectedStock, setSelectedStock] = useState<Kmi30Stock | null>(null);
  const [quickShares, setQuickShares] = useState('100');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const universeMap = useMemo(
    () => Object.fromEntries(kmi30Universe.map((s) => [s.symbol, s])),
    [kmi30Universe],
  );

  const analysis = useMemo(
    () => computePortfolioShariahAnalysis(holdings, universeMap),
    [holdings, universeMap],
  );

  const heldSymbols = useMemo(() => new Set(holdings.map((h) => h.symbol)), [holdings]);

  const holdingWeightMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const cluster of analysis.sectorClusters) {
      for (const st of cluster.stocks) {
        map.set(st.holding.symbol, st.weightPct);
      }
    }
    return map;
  }, [analysis]);

  const filtered = useMemo(() => {
    const base =
      scopeMode === 'PORTFOLIO'
        ? kmi30Universe.filter((s) => heldSymbols.has(s.symbol))
        : kmi30Universe;

    const matching = base.filter((s) => {
      const matchesIndex = indexFilter === 'ALL' || s.indexMembership === indexFilter;
      const matchesCat = categoryFilter === 'ALL' || s.shariahCategory === categoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.shariahCategory.toLowerCase().includes(q);
      return matchesIndex && matchesCat && matchesSearch;
    });

    const sorted = [...matching];
    if (sortBy === 'ONE_YEAR_DESC') {
      sorted.sort((a, b) => (b.oneYearChangePct ?? -999) - (a.oneYearChangePct ?? -999));
    } else if (sortBy === 'CHANGE_DESC') {
      sorted.sort((a, b) => b.changePct - a.changePct);
    } else if (sortBy === 'WEIGHT_DESC') {
      sorted.sort((a, b) => b.psxIndexWeightPct - a.psxIndexWeightPct);
    } else if (sortBy === 'PE_ASC') {
      sorted.sort((a, b) => {
        const pa = a.ratios.peRatio > 0 ? a.ratios.peRatio : 9999;
        const pb = b.ratios.peRatio > 0 ? b.ratios.peRatio : 9999;
        return pa - pb;
      });
    } else if (sortBy === 'YIELD_DESC') {
      sorted.sort((a, b) => b.ratios.dividendYieldPct - a.ratios.dividendYieldPct);
    } else if (sortBy === 'ROE_DESC') {
      sorted.sort((a, b) => b.ratios.roePct - a.ratios.roePct);
    } else if (sortBy === 'DEBT_ASC') {
      sorted.sort(
        (a, b) => a.shariahScreening.debtToAssetsPct - b.shariahScreening.debtToAssetsPct,
      );
    } else if (sortBy === 'PURIF_ASC') {
      sorted.sort(
        (a, b) =>
          a.shariahScreening.charityPurificationPct - b.shariahScreening.charityPurificationPct,
      );
    } else if (scopeMode === 'PORTFOLIO') {
      sorted.sort(
        (a, b) => (holdingWeightMap.get(b.symbol) ?? 0) - (holdingWeightMap.get(a.symbol) ?? 0),
      );
    }
    return sorted;
  }, [
    kmi30Universe,
    scopeMode,
    heldSymbols,
    indexFilter,
    categoryFilter,
    searchQuery,
    sortBy,
    holdingWeightMap,
  ]);

  async function handleQuickAdd(stock: Kmi30Stock) {
    setStatusMessage(null);
    const check = canAddNewStock(holdings, stock.symbol, maxStockCap);
    if (!check.allowed) {
      setStatusMessage(check.reason);
      return;
    }
    const qty = Math.max(1, Number(quickShares) || 100);
    await onQuickAddStock(stock, qty, stock.price);
    setStatusMessage(`Added ${qty} shares of ${stock.symbol} at PKR ${stock.price.toFixed(2)}.`);
  }

  return (
    <div className="space-y-6">
      {/* Portfolio Shariah Compliance & Financial Ratio Scorecard (10-12 Selected Stocks) */}
      <section aria-label="Selected Portfolio Shariah Compliance and Ratio Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>KMI-30 Shariah Compliance</span>
            <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
          </div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {analysis.allFourRulesPassCount}/{holdings.length} Pass 4 Rules
          </div>
          <div className="text-xs text-slate-600">
            {analysis.kmiVerifiedCount} KMI-30 verified · {analysis.sectorClusters.length} Shariah
            sectors
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Weighted Valuation (DPS PSX)
          </div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            P/E {analysis.weightedPe.toFixed(2)}x · P/B {analysis.weightedPb.toFixed(2)}x
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            D/E {analysis.weightedDebtToEquity.toFixed(2)} · Current Ratio{' '}
            {analysis.weightedCurrentRatio.toFixed(2)}x
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Profitability & Yield (Sarmaya)
          </div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            ROE {analysis.weightedRoePct.toFixed(1)}% · Yield {analysis.weightedYieldPct.toFixed(2)}%
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            ROA {analysis.weightedRoaPct.toFixed(1)}% · Payout{' '}
            {analysis.weightedPayoutPct.toFixed(1)}%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">
            Debt Screen & Purification Due
          </div>
          <div className="text-xl font-semibold text-emerald-800 font-mono tabular-nums">
            {formatPkr(analysis.totalAnnualPurificationPkr)} / yr
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Avg Debt/Ast {analysis.weightedDebtToAssetsPct.toFixed(1)}% · Non-Comp Inc{' '}
            {analysis.weightedNonCompliantIncomePct.toFixed(2)}%
          </div>
        </div>
      </section>

      {/* Filter, Scope & Sort Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              KMI-30 & KSE-100 Shariah Compliance & Financial Ratios
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              DPS PSX & Sarmaya financial ratios alongside Meezan 4-test Shariah screening ·{' '}
              {heldSymbols.size} held
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setScopeMode('PORTFOLIO')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scopeMode === 'PORTFOLIO'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                My {heldSymbols.size} Selected Stocks
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('UNIVERSE')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scopeMode === 'UNIVERSE'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All PSX ({kmi30Universe.length})
              </button>
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'ALL', label: `All (${kmi30Universe.length})` },
                  {
                    id: 'KMI_30',
                    label: `KMI-30 (${kmi30Universe.filter((s) => s.indexMembership === 'KMI_30').length})`,
                  },
                  {
                    id: 'KSE_100_SHARIAH',
                    label: `KSE-100 Sh (${kmi30Universe.filter((s) => s.indexMembership === 'KSE_100_SHARIAH').length})`,
                  },
                  {
                    id: 'KMI_ALL_SHARE',
                    label: `KMI All (${kmi30Universe.filter((s) => s.indexMembership === 'KMI_ALL_SHARE').length})`,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setIndexFilter(opt.id);
                    if (opt.id !== 'ALL') setScopeMode('UNIVERSE');
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    indexFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort Shariah ratios"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            >
              <option value="DEFAULT">
                {scopeMode === 'PORTFOLIO' ? 'Sort: Portfolio Weight' : 'Sort: Index Order'}
              </option>
              <option value="ONE_YEAR_DESC">Sort: Best 1Y Perf</option>
              <option value="CHANGE_DESC">Sort: Top 1D Gainers</option>
              <option value="WEIGHT_DESC">Sort: Highest PSX Wt%</option>
              <option value="PE_ASC">Sort: Lowest P/E</option>
              <option value="YIELD_DESC">Sort: Highest Div Yield</option>
              <option value="ROE_DESC">Sort: Highest ROE %</option>
              <option value="DEBT_ASC">Sort: Lowest Debt / Assets</option>
              <option value="PURIF_ASC">Sort: Lowest Purification %</option>
            </select>

            <div className="relative w-full sm:w-52">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search KMI-30 and all PSX stocks"
                placeholder="Search any PSX ticker or sector..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) setScopeMode('UNIVERSE');
                }}
                className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'ALL'
                ? 'bg-emerald-800 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Categories ({scopeMode === 'PORTFOLIO' ? heldSymbols.size : kmi30Universe.length})
          </button>
          {SHARIAH_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-emerald-800 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {statusMessage && (
          <p className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            {statusMessage}
          </p>
        )}
      </section>

      {/* Selected 10-12 Stocks Categorized by Shariah-Compliant Sector */}
      {scopeMode === 'PORTFOLIO' && analysis.sectorClusters.length > 0 && (
        <section
          aria-label="Selected Holdings by Shariah-Compliant Sector"
          className="space-y-4"
        >
          {/* Meezan 4-Rule Portfolio Threshold Meters */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Portfolio-Wide KMI-30 Shariah Audit Thresholds
              </h3>
              <span className="text-xs text-slate-500">
                Weighted averages across your {holdings.length} selected PSX holdings
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between font-medium text-slate-700">
                  <span>Debt / Assets (&lt;37%)</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {analysis.weightedDebtToAssetsPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-700"
                    style={{
                      width: `${Math.min(100, (analysis.weightedDebtToAssetsPct / 37) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between font-medium text-slate-700">
                  <span>Non-Shariah Inv (&lt;33%)</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {analysis.weightedNonCompliantInvPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-700"
                    style={{
                      width: `${Math.min(100, (analysis.weightedNonCompliantInvPct / 33) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between font-medium text-slate-700">
                  <span>Non-Comp Income (&lt;5%)</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {analysis.weightedNonCompliantIncomePct.toFixed(2)}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-700"
                    style={{
                      width: `${Math.min(100, (analysis.weightedNonCompliantIncomePct / 5) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between font-medium text-slate-700">
                  <span>Illiquid Assets (&ge;25%)</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {analysis.weightedIlliquidAssetsPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-700"
                    style={{
                      width: `${Math.min(100, analysis.weightedIlliquidAssetsPct)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Sector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analysis.sectorClusters
              .filter((c) => categoryFilter === 'ALL' || c.category === categoryFilter)
              .map((cluster) => (
                <div
                  key={cluster.category}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{cluster.category}</h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatPkr(cluster.marketValue)} · {cluster.weightPct.toFixed(1)}% weight
                      </p>
                    </div>
                    <div className="text-right text-xs font-mono tabular-nums text-slate-600">
                      <div>
                        P/E {cluster.weightedPe.toFixed(1)}x · ROE {cluster.weightedRoePct.toFixed(0)}%
                      </div>
                      <div className="text-emerald-800">
                        Yield {cluster.weightedYieldPct.toFixed(1)}% · Debt/Ast{' '}
                        {cluster.weightedDebtToAssetsPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {cluster.stocks.map((st) => (
                      <button
                        key={st.holding.symbol}
                        type="button"
                        onClick={() => st.quote && setSelectedStock(st.quote)}
                        className="w-full py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-slate-50 rounded px-1.5 transition-colors"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-emerald-900">
                            {st.holding.symbol}
                          </span>
                          <span className="text-slate-500 ml-1.5 font-mono tabular-nums">
                            {st.weightPct.toFixed(1)}%
                          </span>
                          <span className="text-slate-500 ml-2 truncate">
                            EPS {st.eps.toFixed(1)} · P/E {st.peRatio.toFixed(1)}x
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                          <span className="text-slate-700">ROE {st.roePct.toFixed(0)}%</span>
                          <span className="text-emerald-800">
                            {st.dividendYieldPct.toFixed(1)}%
                          </span>
                          <span
                            className={
                              st.shariahPass ? 'text-emerald-700 font-medium' : 'text-amber-700'
                            }
                          >
                            {st.shariahPass ? 'Pass' : 'Review'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Screener Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-3">Ticker</th>
                <th className="py-3 px-2.5">Category</th>
                <th className="py-3 px-2.5 text-right">Price</th>
                <th className="py-3 px-2.5 text-right">P/E</th>
                <th className="py-3 px-2.5 text-right">EPS</th>
                <th className="py-3 px-2.5 text-right">P/B</th>
                <th className="py-3 px-2.5 text-right">ROE</th>
                <th className="py-3 px-2.5 text-right">Yield</th>
                <th className="py-3 px-2.5 text-right">D/E</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Debt/Ast</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Purif</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 px-4 text-center text-xs text-slate-500">
                    No matching KMI-30 stocks for the current filter. Try switching to All KMI-30 or clearing search.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, searchQuery.trim() ? filtered.length : visibleLimit).map((s) => {
                  const isHeld = heldSymbols.has(s.symbol);
                  const indexLabel =
                    s.indexMembership === 'KMI_30'
                      ? 'KMI-30'
                      : s.indexMembership === 'KSE_100_SHARIAH'
                        ? 'KSE-100 Sh'
                        : s.indexMembership === 'KMI_ALL_SHARE'
                          ? 'KMI All'
                          : 'PSX';

                  return (
                    <tr key={s.symbol} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setSelectedStock(s)}
                          className="text-left group"
                        >
                          <div className="font-semibold text-emerald-900 group-hover:underline">
                            {s.symbol}{' '}
                            <span className="text-[11px] font-normal font-mono text-slate-500">
                              {s.psxIndexWeightPct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 truncate max-w-[140px]">
                            {indexLabel} · {s.name}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-2.5 text-xs text-slate-600 max-w-[130px] truncate">
                        {s.shariahCategory}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-900">{s.price.toFixed(2)}</div>
                        <div
                          className={`text-xs ${
                            s.changePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {s.changePct >= 0 ? '+' : ''}
                          {s.changePct.toFixed(2)}%
                          {s.oneYearChangePct !== undefined && (
                            <span className="ml-1 text-[11px]">
                              (1Y {s.oneYearChangePct >= 0 ? '+' : ''}
                              {s.oneYearChangePct.toFixed(0)}%)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {s.ratios.peRatio > 0 ? `${s.ratios.peRatio.toFixed(2)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {s.ratios.eps > 0 ? s.ratios.eps.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {s.ratios.roePct > 0 ? `${s.ratios.pbRatio.toFixed(2)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {s.ratios.roePct > 0 ? `${s.ratios.roePct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-800 whitespace-nowrap">
                        {s.ratios.dividendYieldPct > 0 ? `${s.ratios.dividendYieldPct.toFixed(2)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {s.ratios.roePct > 0 ? s.ratios.debtToEquity.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {s.shariahScreening.debtToAssetsPct > 0
                          ? `${s.shariahScreening.debtToAssetsPct.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {s.shariahScreening.charityPurificationPct > 0
                          ? `${s.shariahScreening.charityPurificationPct.toFixed(2)}%`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`https://dps.psx.com.pk/company/${encodeURIComponent(s.symbol)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${s.symbol} on DPS PSX`}
                            title={`Open ${s.symbol} on DPS PSX`}
                            className="p-1.5 text-slate-500 hover:text-emerald-800 rounded hover:bg-slate-100"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                          {isHeld ? (
                            <button
                              type="button"
                              onClick={() => setSelectedStock(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ratios</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(s)}
                              aria-label={`Add ${s.symbol} to portfolio`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!searchQuery.trim() && filtered.length > visibleLimit && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {visibleLimit} of {filtered.length} matching PSX stocks
            </span>
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 50)}
              className="font-medium text-emerald-800 hover:underline"
            >
              Show 50 More Stocks
            </button>
          </div>
        )}
      </section>

      {/* Stock Financial & Shariah Detail Modal */}
      {selectedStock && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-detail-title"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="stock-detail-title" className="text-lg font-semibold text-slate-900">
                  {selectedStock.symbol} — {selectedStock.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedStock.indexMembership === 'KMI_30'
                    ? 'KMI-30 Index'
                    : selectedStock.indexMembership === 'KSE_100_SHARIAH'
                      ? 'KSE-100 Shariah'
                      : selectedStock.indexMembership === 'KMI_ALL_SHARE'
                        ? 'KMI All-Share'
                        : 'PSX All-Share'}{' '}
                  · {selectedStock.psxIndexWeightPct.toFixed(2)}% PSX Wt ·{' '}
                  {selectedStock.shariahCategory} · {selectedStock.shariahScreening.compliantStatus}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close stock details"
                onClick={() => setSelectedStock(null)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-xs text-slate-500">Live Price &amp; Perf</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  PKR {selectedStock.price.toFixed(2)}
                </div>
                <div className="text-[11px] font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                  <span
                    className={
                      selectedStock.changePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }
                  >
                    1D {selectedStock.changePct >= 0 ? '+' : ''}
                    {selectedStock.changePct.toFixed(2)}%
                  </span>
                  {selectedStock.oneYearChangePct !== undefined && (
                    <span
                      className={
                        selectedStock.oneYearChangePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }
                    >
                      · 1Y {selectedStock.oneYearChangePct >= 0 ? '+' : ''}
                      {selectedStock.oneYearChangePct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-xs text-slate-500">52W Range</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {selectedStock.low52w} – {selectedStock.high52w}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-xs text-slate-500">Market Cap</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  PKR {selectedStock.ratios.marketCapBln.toFixed(1)}B
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="text-xs text-slate-500">Next Ex-Div Date</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {selectedStock.nextExDate}
                </div>
              </div>
            </div>

            {/* 52-Week Price Position Bar + 1Y Sparkline + External Links */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[200px] space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>52W Low: {selectedStock.low52w}</span>
                    <span className="font-medium text-slate-900">
                      52-Week Price Band Position
                    </span>
                    <span>52W High: {selectedStock.high52w}</span>
                  </div>
                  <div className="h-2 bg-slate-200 rounded-full relative overflow-hidden">
                    <div
                      className="h-full bg-emerald-700 rounded-full"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            4,
                            ((selectedStock.price - selectedStock.low52w) /
                              Math.max(1, selectedStock.high52w - selectedStock.low52w)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pl-3 border-l border-slate-200">
                  <span className="text-slate-500 font-medium">1Y Trend</span>
                  <StockSparklineSvg
                    symbol={selectedStock.symbol}
                    oneYearChangePct={selectedStock.oneYearChangePct ?? 0}
                    changePct={selectedStock.changePct}
                    width={96}
                    height={28}
                  />
                </div>
              </div>

              <div
                data-testid="screener-external-links"
                className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-semibold text-slate-700">Inspect on External Markets:</span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`https://dps.psx.com.pk/company/${encodeURIComponent(selectedStock.symbol)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-md font-medium text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <span>DPS PSX</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <a
                    href={`https://www.tradingview.com/symbols/PSX-${encodeURIComponent(selectedStock.symbol)}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-md font-medium text-slate-800 hover:bg-sky-50 hover:border-sky-400"
                  >
                    <span>TradingView</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <a
                    href={`https://investify.pk/stocks/${encodeURIComponent(selectedStock.symbol)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-md font-medium text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <span>Investify</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <a
                    href={`https://sarmaya.pk/stocks/${encodeURIComponent(selectedStock.symbol)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-md font-medium text-slate-800 hover:bg-emerald-50 hover:border-emerald-400"
                  >
                    <span>Sarmaya</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  DPS PSX & Sarmaya Ratios
                </h4>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Price / Earnings (P/E)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.peRatio > 0 ? `${selectedStock.ratios.peRatio.toFixed(2)}x` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Earnings Yield (1 / P/E)</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      {selectedStock.ratios.peRatio > 0
                        ? `${(100 / selectedStock.ratios.peRatio).toFixed(2)}%`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Trailing EPS</span>
                    <span className="font-mono tabular-nums font-medium">
                      PKR {selectedStock.ratios.eps.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Price / Book (P/B)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.pbRatio.toFixed(2)}x
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Return on Equity (ROE)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.roePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Return on Assets (ROA)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.roaPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Dividend Yield / Payout</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.dividendYieldPct.toFixed(2)}% /{' '}
                      {selectedStock.ratios.payoutRatioPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Current Ratio / D/E</span>
                    <span className="font-mono tabular-nums font-medium">
                      {selectedStock.ratios.currentRatio.toFixed(2)} /{' '}
                      {selectedStock.ratios.debtToEquity.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  Meezan / KMI-30 Shariah Screening
                </h4>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Interest Debt / Total Assets (&lt; 37%)</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      {selectedStock.shariahScreening.debtToAssetsPct.toFixed(1)}% ·{' '}
                      {selectedStock.shariahScreening.debtToAssetsPct < 37 ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Non-Shariah Inv / Assets (&lt; 33%)</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      {selectedStock.shariahScreening.nonCompliantInvPct.toFixed(1)}% ·{' '}
                      {selectedStock.shariahScreening.nonCompliantInvPct < 33 ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Non-Compliant Inc / Rev (&lt; 5%)</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      {selectedStock.shariahScreening.nonCompliantIncomePct.toFixed(2)}% ·{' '}
                      {selectedStock.shariahScreening.nonCompliantIncomePct < 5 ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Illiquid Assets / Total (&ge; 25%)</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      {selectedStock.shariahScreening.illiquidAssetsPct.toFixed(1)}% ·{' '}
                      {selectedStock.shariahScreening.illiquidAssetsPct >= 25 ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-700 font-medium">Dividend Charity Purification</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {selectedStock.shariahScreening.charityPurificationPct.toFixed(2)}% ·{' '}
                      {isKmi30RulesPassed(selectedStock.shariahScreening) ? 'KMI Verified' : 'Check'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="quick-add-qty" className="text-xs font-medium text-slate-700">
                  Shares to add:
                </label>
                <input
                  id="quick-add-qty"
                  type="number"
                  min="1"
                  value={quickShares}
                  onChange={(e) => setQuickShares(e.target.value)}
                  className="w-24 h-9 px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  await handleQuickAdd(selectedStock);
                  setSelectedStock(null);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
              >
                {heldSymbols.has(selectedStock.symbol)
                  ? `Add More ${selectedStock.symbol} Shares`
                  : `Add ${selectedStock.symbol} to Portfolio`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
