import { useMemo, useState } from 'react';
import { Check, Plus, Scale, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type {
  Kmi30Stock,
  PsxHolding,
  RebalanceRow,
  RebalanceStrategy,
} from '../types/portfolio';
import {
  canAddNewStock,
  computeRebalancePlan,
  formatPkr,
  suggestDiversificationAdditions,
} from '../utils/portfolioMath';
import { WeightComparisonBarChart, type WeightBarItem } from './PortfolioCharts';

interface RebalanceViewProps {
  holdings: PsxHolding[];
  kmi30Universe: Kmi30Stock[];
  universeMap: Record<string, Kmi30Stock>;
  maxStockCap: number;
  onApplyRebalance: (rows: RebalanceRow[]) => Promise<void>;
  onQuickAddStock: (stock: Kmi30Stock, shares: number, avgCost: number) => Promise<void>;
}

const STRATEGY_META: { id: RebalanceStrategy; label: string; description: string }[] = [
  {
    id: 'PSX_INDEX_WEIGHT',
    label: 'PSX Weight %',
    description: 'Weights holdings proportionally to their PSX KMI/KSE free-float market cap share.',
  },
  {
    id: 'SECTOR_BALANCED',
    label: 'Sector Balanced',
    description: 'Caps any single Shariah sector at 25% while ranking within sectors by PSX weight.',
  },
  {
    id: 'EQUAL_WEIGHT',
    label: 'Equal Weight',
    description: 'Distributes equity evenly across all held positions to eliminate single-stock risk.',
  },
  {
    id: 'DIVIDEND_TILT',
    label: 'Dividend Tilt',
    description: 'Tilts capital toward higher trailing Shariah dividend-yielding PSX stocks.',
  },
  {
    id: 'CUSTOM',
    label: 'Custom %',
    description: 'Set your own target weight percentage per holding and auto-calculate share trades.',
  },
];

export function RebalanceView({
  holdings,
  kmi30Universe,
  universeMap,
  maxStockCap,
  onApplyRebalance,
  onQuickAddStock,
}: RebalanceViewProps) {
  const [strategy, setStrategy] = useState<RebalanceStrategy>('PSX_INDEX_WEIGHT');
  const [additionalCashInput, setAdditionalCashInput] = useState('0');
  const [buyOnly, setBuyOnly] = useState(false);
  const [customWeights, setCustomWeights] = useState<Record<string, number>>(() => {
    const equal = holdings.length > 0 ? Number((100 / holdings.length).toFixed(1)) : 0;
    return Object.fromEntries(holdings.map((h) => [h.symbol, equal]));
  });
  const [applying, setApplying] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const additionalCashPkr = Math.max(0, Number(additionalCashInput) || 0);

  const plan = useMemo(
    () =>
      computeRebalancePlan({
        holdings,
        universeMap,
        strategy,
        customWeights,
        additionalCashPkr,
        buyOnly,
      }),
    [holdings, universeMap, strategy, customWeights, additionalCashPkr, buyOnly],
  );

  const diversification = useMemo(
    () => suggestDiversificationAdditions(holdings, kmi30Universe, maxStockCap),
    [holdings, kmi30Universe, maxStockCap],
  );

  const chartItems: WeightBarItem[] = useMemo(
    () =>
      [...plan.rows]
        .sort((a, b) => b.targetWeightPct - a.targetWeightPct)
        .map((r) => ({
          symbol: r.symbol,
          label: r.shariahCategory,
          actualPct: r.currentWeightPct,
          targetPct: r.targetWeightPct,
          secondaryLabel:
            r.action === 'HOLD'
              ? 'On Target'
              : `${r.deltaShares > 0 ? '+' : ''}${r.deltaShares} sh`,
        })),
    [plan.rows],
  );

  const sectorComparison = useMemo(() => {
    const totalBench = kmi30Universe.reduce((s, st) => s + st.psxIndexWeightPct, 0);
    const benchByCat = new Map<string, number>();
    for (const st of kmi30Universe) {
      benchByCat.set(
        st.shariahCategory,
        (benchByCat.get(st.shariahCategory) ?? 0) +
          (totalBench > 0 ? (st.psxIndexWeightPct / totalBench) * 100 : 0),
      );
    }

    const currentByCat = new Map<string, number>();
    const targetByCat = new Map<string, number>();
    for (const r of plan.rows) {
      currentByCat.set(r.shariahCategory, (currentByCat.get(r.shariahCategory) ?? 0) + r.currentWeightPct);
      targetByCat.set(r.shariahCategory, (targetByCat.get(r.shariahCategory) ?? 0) + r.targetWeightPct);
    }

    const allCats = Array.from(
      new Set([...benchByCat.keys(), ...currentByCat.keys()]),
    );
    return allCats
      .map((category) => ({
        category,
        currentPct: Number((currentByCat.get(category) ?? 0).toFixed(1)),
        targetPct: Number((targetByCat.get(category) ?? 0).toFixed(1)),
        psxBenchPct: Number((benchByCat.get(category) ?? 0).toFixed(1)),
      }))
      .sort((a, b) => b.psxBenchPct - a.psxBenchPct);
  }, [kmi30Universe, plan.rows]);

  const activeStrategyInfo = STRATEGY_META.find((s) => s.id === strategy) ?? STRATEGY_META[0];
  const hasTrades = plan.rows.some((r) => r.deltaShares !== 0);
  const customTotalPct = holdings.reduce((s, h) => s + (Number(customWeights[h.symbol]) || 0), 0);

  function handleSelectStrategy(next: RebalanceStrategy) {
    setStatusMsg(null);
    if (next === 'CUSTOM') {
      const seed: Record<string, number> = {};
      for (const r of plan.rows) {
        seed[r.symbol] = r.targetWeightPct;
      }
      setCustomWeights((prev) => ({ ...seed, ...prev }));
    }
    setStrategy(next);
  }

  async function handleApplyAll() {
    if (!hasTrades) return;
    setApplying(true);
    setStatusMsg(null);
    try {
      await onApplyRebalance(plan.rows);
      setAdditionalCashInput('0');
      setStatusMsg('Applied rebalance trades to your PSX holdings.');
    } finally {
      setApplying(false);
    }
  }

  async function handleApplySingleRow(row: RebalanceRow) {
    if (row.deltaShares === 0) return;
    setApplying(true);
    setStatusMsg(null);
    try {
      await onApplyRebalance([row]);
      setStatusMsg(
        `Applied ${row.action === 'BUY' ? '+' : ''}${row.deltaShares} shares of ${row.symbol}.`,
      );
    } finally {
      setApplying(false);
    }
  }

  async function handleAddCandidate(stock: Kmi30Stock) {
    setStatusMsg(null);
    const check = canAddNewStock(holdings, stock.symbol, maxStockCap);
    if (!check.allowed) {
      setStatusMsg(check.reason);
      return;
    }
    // Suggest ~PKR 75,000 starter tranche or at least 25 shares
    const qty = Math.max(25, Math.round(75000 / Math.max(1, stock.price)));
    await onQuickAddStock(stock, qty, stock.price);
    setStatusMsg(
      `Added ${qty} shares of ${stock.symbol} (${stock.shariahCategory}) for sector diversification.`,
    );
  }

  return (
    <div className="space-y-6">
      {/* Controls & Strategy Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              PSX Weightage Diversification & Portfolio Rebalancer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{activeStrategyInfo.description}</p>
          </div>

          <button
            type="button"
            data-testid="apply-rebalance-btn"
            disabled={!hasTrades || applying || holdings.length === 0}
            onClick={handleApplyAll}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:bg-slate-200 disabled:text-slate-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{applying ? 'Applying...' : 'Apply Rebalance to Portfolio'}</span>
          </button>
        </div>

        {/* Strategy Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {STRATEGY_META.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectStrategy(s.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                strategy === s.id
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Cash Deployment & Mode Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100 items-end">
          <div>
            <label
              htmlFor="rebalance-extra-cash"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Additional Cash to Deploy (PKR)
            </label>
            <input
              id="rebalance-extra-cash"
              type="number"
              min="0"
              step="5000"
              value={additionalCashInput}
              onChange={(e) => setAdditionalCashInput(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="flex items-center h-10">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={buyOnly}
                onChange={(e) => setBuyOnly(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              <span>Buy-Only Mode (deploy cash without selling)</span>
            </label>
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-end gap-4 text-xs text-slate-600 font-mono tabular-nums">
            {strategy === 'CUSTOM' && (
              <span>
                Custom Sum:{' '}
                <strong
                  className={
                    Math.abs(customTotalPct - 100) <= 1 ? 'text-emerald-800' : 'text-amber-700'
                  }
                >
                  {customTotalPct.toFixed(1)}%
                </strong>{' '}
                (auto-normalized to 100%)
              </span>
            )}
            <span>Trades ignore orders below PKR 1,500 to avoid fee drag</span>
          </div>
        </div>

        {statusMsg && (
          <p
            role="status"
            className="text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5"
          >
            {statusMsg}
          </p>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Current Equity Value</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(plan.currentEquityTotal)}
          </div>
          <div className="text-xs text-slate-600">{holdings.length} active KMI/Shariah stocks</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Projected Post-Rebalance</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(plan.projectedEquityTotal)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Added Cash: {formatPkr(plan.additionalCashPkr)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Total Buy / Trim Turnover</div>
          <div className="text-xl font-semibold text-emerald-800 font-mono tabular-nums">
            +{formatPkr(plan.totalBuyPkr)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Trim Proceeds: {formatPkr(plan.totalTrimPkr)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Max Drift & Residual Cash</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {plan.maxDriftPct.toFixed(1)}% max drift
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Residual Cash: {formatPkr(plan.estimatedResidualCash)}
          </div>
        </div>
      </section>

      {/* Weightage Chart + Sector vs PSX Benchmark */}
      {holdings.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <WeightComparisonBarChart
              title="Portfolio Weight vs Target Weightage (%)"
              subtitle={`Current equity allocation compared against ${activeStrategyInfo.label}`}
              items={chartItems}
              actualLabel="Current Weight %"
              targetLabel={activeStrategyInfo.label}
            />
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Sector Mix vs PSX Shariah Index
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Spot missing or underweight Shariah categories
                </p>
              </div>
              <Scale className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            </div>

            <div className="divide-y divide-slate-100">
              {sectorComparison.map((sc) => (
                <div key={sc.category} className="py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-800">{sc.category}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      You {sc.currentPct.toFixed(1)}% · Target {sc.targetPct.toFixed(1)}% · PSX{' '}
                      {sc.psxBenchPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden flex gap-0.5">
                    <div
                      className="h-full bg-emerald-700 rounded-full"
                      style={{ width: `${Math.min(100, sc.currentPct)}%` }}
                      title={`Current: ${sc.currentPct}%`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Rebalance Action Sheet */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Exact Share Rebalance Orders
              </h3>
              <p className="text-xs text-slate-500">
                Review BUY / TRIM share counts before updating your portfolio
              </p>
            </div>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {plan.rows.filter((r) => r.action !== 'HOLD').length} rebalance action
            {plan.rows.filter((r) => r.action !== 'HOLD').length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Ticker</th>
                <th className="py-3 px-3 text-right">Price</th>
                <th className="py-3 px-3 text-right">Current</th>
                <th className="py-3 px-3 text-right">PSX Wt%</th>
                <th className="py-3 px-3 text-right">Target Wt%</th>
                <th className="py-3 px-3 text-right">Drift</th>
                <th className="py-3 px-3">Action</th>
                <th className="py-3 px-3 text-right">Trade Sh</th>
                <th className="py-3 px-3 text-right">Trade PKR</th>
                <th className="py-3 px-4 text-right">Apply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 px-4 text-center text-xs text-slate-500">
                    Add PSX holdings first to generate a weightage rebalance plan.
                  </td>
                </tr>
              ) : (
                plan.rows.map((r) => (
                  <tr key={r.symbol} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{r.symbol}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[140px]">
                        {r.shariahCategory}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {r.livePrice.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <div className="font-medium text-slate-900">{r.currentWeightPct.toFixed(1)}%</div>
                      <div className="text-xs text-slate-500">
                        {r.currentShares.toLocaleString()} sh
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                      {r.psxBenchmarkWeightPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {strategy === 'CUSTOM' ? (
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          aria-label={`Target weight for ${r.symbol}`}
                          value={customWeights[r.symbol] ?? r.targetWeightPct}
                          onChange={(e) =>
                            setCustomWeights((prev) => ({
                              ...prev,
                              [r.symbol]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-20 h-8 px-2 text-right font-mono tabular-nums border border-slate-300 rounded bg-white"
                        />
                      ) : (
                        <span className="font-medium text-sky-800">
                          {r.targetWeightPct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums ${
                        Math.abs(r.driftPct) >= 3
                          ? r.driftPct > 0
                            ? 'text-red-700'
                            : 'text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {r.driftPct >= 0 ? '+' : ''}
                      {r.driftPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 font-medium">
                      <span
                        className={
                          r.action === 'BUY'
                            ? 'text-emerald-800'
                            : r.action === 'TRIM'
                              ? 'text-red-700'
                              : 'text-slate-500'
                        }
                      >
                        {r.action}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {r.deltaShares > 0 ? `+${r.deltaShares}` : r.deltaShares}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                        r.deltaPkr > 0
                          ? 'text-emerald-800'
                          : r.deltaPkr < 0
                            ? 'text-red-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {r.deltaPkr >= 0 ? '+' : ''}
                      {formatPkr(r.deltaPkr)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {r.deltaShares !== 0 ? (
                        <button
                          type="button"
                          disabled={applying}
                          onClick={() => handleApplySingleRow(r)}
                          className="px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50 rounded hover:bg-emerald-100"
                        >
                          Apply
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Diversification Advisor (KMI-30 & KSE-100 Shariah) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Shariah Diversification Opportunities (KMI-30 & KSE-100 Shariah)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Top unheld Shariah constituents that close your sector gaps vs PSX benchmark
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 font-mono tabular-nums">
            <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <span>
              {holdings.length} stocks held · No stock limit
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {diversification.suggestions.map((item) => {
            return (
              <div
                key={item.stock.symbol}
                className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3 bg-slate-50/50"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 text-sm">
                        {item.stock.symbol}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {item.stock.indexMembership === 'KMI_30' ? 'KMI-30' : 'KSE-100 Shariah'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 truncate max-w-[210px]">
                        {item.stock.name}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs">
                      <div className="font-semibold text-slate-900">
                        PKR {item.stock.price.toFixed(2)}
                      </div>
                      <div className="text-emerald-800">
                        {item.stock.ratios.dividendYieldPct.toFixed(1)}% div
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">{item.reason}</p>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono tabular-nums text-slate-600">
                    PSX Wt {item.stock.psxIndexWeightPct.toFixed(1)}% · Target ~
                    {item.suggestedWeightPct.toFixed(0)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddCandidate(item.stock)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Stock</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
