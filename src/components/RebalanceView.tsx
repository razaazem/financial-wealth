import { useMemo, useState } from 'react';
import {
  Check,
  Coins,
  Plus,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type {
  CapitalAllocationMode,
  FundAccount,
  Kmi30Stock,
  PsxHolding,
  RebalanceRow,
  RebalanceStrategy,
} from '../types/portfolio';
import {
  canAddNewStock,
  computeCapitalDeploymentPlan,
  formatPkr,
  isShariahCompliantStock,
  suggestDiversificationAdditions,
} from '../utils/portfolioMath';
import { WeightComparisonBarChart, type WeightBarItem } from './PortfolioCharts';

interface RebalanceViewProps {
  portfolioName?: string;
  holdings: PsxHolding[];
  funds: FundAccount[];
  portfolioFreeCash: number;
  kmi30Universe: Kmi30Stock[];
  universeMap: Record<string, Kmi30Stock>;
  maxStockCap: number;
  onApplyRebalance: (rows: RebalanceRow[]) => Promise<void>;
  onQuickAddStock: (stock: Kmi30Stock, shares: number, avgCost: number) => Promise<void>;
  onAddCashToFreeCash?: (addPkr: number) => Promise<void>;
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
    id: 'CORE_SATELLITE',
    label: 'Core-Satellite 75/25',
    description: 'Allocates 75% to top KMI-30 blue-chip leaders and 25% to high-ROE/dividend satellite growth picks.',
  },
  {
    id: 'RISK_PARITY',
    label: 'Risk Parity',
    description: 'Inverse-volatility risk weighting favoring stable 52W spread and lower leverage Shariah equities.',
  },
  {
    id: 'BARBELL',
    label: 'Barbell 70/30',
    description: 'Concentrates 70% in defensive high-yield core holdings and 30% in high-momentum alpha leaders.',
  },
  {
    id: 'CUSTOM',
    label: 'Custom %',
    description: 'Set your own target weight percentage per holding and auto-calculate exact shares.',
  },
];

const QUICK_AMOUNTS = [50000, 100000, 200000, 500000];

export function RebalanceView({
  portfolioName = 'Main Long-Term Portfolio',
  holdings,
  funds,
  portfolioFreeCash,
  kmi30Universe,
  universeMap,
  maxStockCap,
  onApplyRebalance,
  onQuickAddStock,
  onAddCashToFreeCash,
}: RebalanceViewProps) {
  const [strategy, setStrategy] = useState<RebalanceStrategy>('PSX_INDEX_WEIGHT');
  const [newMoneyInput, setNewMoneyInput] = useState('200000');
  const [buyOnly, setBuyOnly] = useState(true);
  const [allocationMode, setAllocationMode] = useState<CapitalAllocationMode>('SMART_ANALYSIS');
  const [emergencyTargetPct, setEmergencyTargetPct] = useState(22);
  const [cashCushionTargetPct, setCashCushionTargetPct] = useState(10);
  const [customWeights, setCustomWeights] = useState<Record<string, number>>(() => {
    const equal = holdings.length > 0 ? Number((100 / holdings.length).toFixed(1)) : 0;
    return Object.fromEntries(holdings.map((h) => [h.symbol, equal]));
  });
  const [applying, setApplying] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const newMoneyPkr = Math.max(0, Number(newMoneyInput) || 0);

  const deploymentPlan = useMemo(
    () =>
      computeCapitalDeploymentPlan({
        holdings,
        funds,
        universeMap,
        portfolioFreeCash,
        newMoneyPkr,
        strategy,
        customWeights,
        buyOnly,
        allocationMode,
        emergencyTargetPct,
        cashCushionTargetPct,
      }),
    [
      holdings,
      funds,
      universeMap,
      portfolioFreeCash,
      newMoneyPkr,
      strategy,
      customWeights,
      buyOnly,
      allocationMode,
      emergencyTargetPct,
      cashCushionTargetPct,
    ],
  );

  const plan = deploymentPlan.rebalancePlan;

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
    const shariahBenchmarkUniverse = kmi30Universe.filter(isShariahCompliantStock);
    const totalBench = shariahBenchmarkUniverse.reduce((s, st) => s + st.psxIndexWeightPct, 0);
    const benchByCat = new Map<string, number>();
    for (const st of shariahBenchmarkUniverse) {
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

    return Array.from(new Set([...benchByCat.keys(), ...currentByCat.keys()]))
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
  const totalIdealTargetSum = plan.rows.reduce((s, r) => s + r.idealTargetValue, 0);
  const totalActualAfterSum = plan.rows.reduce((s, r) => s + r.targetValue, 0);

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
      if (onAddCashToFreeCash && deploymentPlan.totalCashReserveAddPkr > 0) {
        await onAddCashToFreeCash(deploymentPlan.totalCashReserveAddPkr);
      }
      setNewMoneyInput('0');
      setStatusMsg('Applied exact rebalance trades to your PSX holdings.');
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
        `Applied ${row.action === 'BUY' ? '+' : ''}${row.deltaShares} shares of ${row.symbol} (${formatPkr(row.deltaPkr)}).`,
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
    const qty = Math.max(25, Math.round(75000 / Math.max(1, stock.price)));
    await onQuickAddStock(stock, qty, stock.price);
    setStatusMsg(
      `Added ${qty} shares of ${stock.symbol} (${stock.shariahCategory}) for sector diversification.`,
    );
  }

  return (
    <div className="space-y-6">
      {/* Smart Capital & New Money Deployment Planner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Smart New Money, Emergency Fund &amp; Cash Allocator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter new cash you want to deploy in <strong>{portfolioName}</strong> — we analyze your liquid PQFT reserve, free cash cushion, and underweight PSX stocks.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs shrink-0 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setAllocationMode('SMART_ANALYSIS')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                allocationMode === 'SMART_ANALYSIS'
                  ? 'bg-emerald-800 text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Smart Analysis Split
            </button>
            <button
              type="button"
              onClick={() => setAllocationMode('EQUITY_ONLY')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                allocationMode === 'EQUITY_ONLY'
                  ? 'bg-emerald-800 text-white'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              100% PSX Equities
            </button>
          </div>
        </div>

        {/* Deposit Amount + Quick Presets + Reserve Target Sliders */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div className="lg:col-span-4 space-y-1.5">
            <label
              htmlFor="new-money-input"
              className="block text-xs font-semibold text-slate-800"
            >
              Add New Money to Invest (PKR)
            </label>
            <input
              id="new-money-input"
              data-testid="new-money-input"
              type="number"
              min="0"
              step="5000"
              value={newMoneyInput}
              onChange={(e) => setNewMoneyInput(e.target.value)}
              className="w-full h-10 px-3 text-sm font-semibold font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setNewMoneyInput(String(amt))}
                  className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border ${
                    newMoneyPkr === amt
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  +{(amt / 1000).toFixed(0)}k
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNewMoneyInput('0')}
                className="px-2 py-1 text-[11px] font-mono rounded border bg-white text-slate-600 border-slate-300 hover:bg-slate-100"
              >
                0
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="emergency-target-pct" className="font-medium text-slate-700">
                Emergency Fund Target (% of Wealth)
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {emergencyTargetPct}%
              </span>
            </div>
            <input
              id="emergency-target-pct"
              type="range"
              min={10}
              max={40}
              step={2}
              value={emergencyTargetPct}
              onChange={(e) => setEmergencyTargetPct(Number(e.target.value))}
              className="w-full accent-emerald-800"
            />
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              Target: {formatPkr(deploymentPlan.recommendedEmergencyTargetPkr)} (Current PQFT:{' '}
              {formatPkr(deploymentPlan.currentLiquidEmergencyPkr)})
            </div>
          </div>

          <div className="lg:col-span-4 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="cash-cushion-pct" className="font-medium text-slate-700">
                Portfolio Cash Reserve Target
              </label>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {cashCushionTargetPct}%
              </span>
            </div>
            <input
              id="cash-cushion-pct"
              type="range"
              min={5}
              max={25}
              step={1}
              value={cashCushionTargetPct}
              onChange={(e) => setCashCushionTargetPct(Number(e.target.value))}
              className="w-full accent-emerald-800"
            />
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              Target: {formatPkr(deploymentPlan.recommendedCashCushionPkr)} (Current Free Cash:{' '}
              {formatPkr(deploymentPlan.currentFreeCashPkr)})
            </div>
          </div>
        </div>

        {/* 3 Recommendation Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Emergency Fund */}
          <div
            data-testid="emergency-recommendation-card"
            className="border border-sky-200 bg-sky-50/50 rounded-xl p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sky-950 inline-flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-sky-700" aria-hidden="true" />
                Put in Emergency Fund
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-sky-900">
                {deploymentPlan.emergencyFundAddPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatPkr(deploymentPlan.emergencyFundAddPkr)}
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              Liquid PQFT Now: {formatPkr(deploymentPlan.currentLiquidEmergencyPkr)} · Need:{' '}
              {formatPkr(deploymentPlan.recommendedEmergencyTargetPkr)}
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              {deploymentPlan.emergencyReason}
            </p>
          </div>

          {/* Card 2: Cash Cushion */}
          <div
            data-testid="cash-recommendation-card"
            className="border border-amber-200 bg-amber-50/50 rounded-xl p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-amber-700" aria-hidden="true" />
                Hold as Free Cash Reserve
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-amber-900">
                {deploymentPlan.cashReserveAddPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatPkr(deploymentPlan.totalCashReserveAddPkr)}
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              Cushion: {formatPkr(deploymentPlan.plannedCashReserveAddPkr)} + Rounding:{' '}
              {formatPkr(deploymentPlan.roundingResidualCashPkr)}
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{deploymentPlan.cashReason}</p>
          </div>

          {/* Card 3: Equities Deploy */}
          <div
            data-testid="equity-recommendation-card"
            className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-950 inline-flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                Invest in PSX Equities
              </span>
              <span className="text-xs font-mono tabular-nums font-semibold text-emerald-900">
                {deploymentPlan.equityDeployPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-2xl font-semibold text-emerald-900 font-mono tabular-nums">
              {formatPkr(
                newMoneyPkr > 0
                  ? deploymentPlan.actualEquityInvestedPkr
                  : plan.totalBuyPkr,
              )}
            </div>
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              {plan.rows.filter((r) => r.deltaShares > 0).length} stocks to buy ·{' '}
              {plan.rows.filter((r) => r.deltaShares > 0).reduce((s, r) => s + r.deltaShares, 0)}{' '}
              shares
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              Automatically distributed below into your most underweight KMI-30 / Shariah stocks to close weight drift.
            </p>
          </div>
        </div>
      </section>

      {/* Rebalance Strategy Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Weightage Strategy &amp; Rebalance Mode
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{activeStrategyInfo.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={buyOnly}
                onChange={(e) => setBuyOnly(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              <span>Buy-Only (deploy cash without selling)</span>
            </label>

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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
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

          {strategy === 'CUSTOM' && (
            <span className="text-xs font-mono tabular-nums text-slate-600">
              Custom Sum:{' '}
              <strong
                className={
                  Math.abs(customTotalPct - 100) <= 1 ? 'text-emerald-800' : 'text-amber-700'
                }
              >
                {customTotalPct.toFixed(1)}%
              </strong>{' '}
              (auto-normalized)
            </span>
          )}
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

      {/* Accurate Current Value vs Target Investment Sheet */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Exact Rebalance &amp; New Investment Breakdown
              </h3>
              <p className="text-xs text-slate-500">
                Side-by-side Current Value, Ideal Target Value (PKR), and exact Shares to Buy or Trim
              </p>
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600">
            Current: <strong className="text-slate-900">{formatPkr(plan.currentEquityTotal)}</strong>{' '}
            → Target: <strong className="text-emerald-800">{formatPkr(plan.projectedEquityTotal)}</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Ticker</th>
                <th className="py-3 px-3 text-right">Price</th>
                <th className="py-3 px-3 text-right">Current Value</th>
                <th className="py-3 px-3 text-right">Should Be (Target)</th>
                <th className="py-3 px-3 text-right">Drift</th>
                <th className="py-3 px-3">Action</th>
                <th className="py-3 px-3 text-right">Invest / Trim (PKR)</th>
                <th className="py-3 px-3 text-right">Shares</th>
                <th className="py-3 px-4 text-right">Apply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 px-4 text-center text-xs text-slate-500">
                    Add PSX holdings first to generate an exact weightage rebalance plan.
                  </td>
                </tr>
              ) : (
                plan.rows.map((r) => (
                  <tr key={r.symbol} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{r.symbol}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[140px]">
                        {r.shariahCategory}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {r.livePrice.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <div className="font-medium text-slate-900">
                        {formatPkr(r.currentValue)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.currentWeightPct.toFixed(1)}% · {r.currentShares.toLocaleString()} sh
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <div className="font-medium text-sky-900">
                        {formatPkr(r.idealTargetValue)}
                      </div>
                      <div className="text-[11px] text-slate-500">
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
                            className="w-16 h-6 px-1 text-right font-mono border border-slate-300 rounded bg-white text-[11px]"
                          />
                        ) : (
                          <span>
                            {r.targetWeightPct.toFixed(1)}% · Post {formatPkr(r.targetValue)}
                          </span>
                        )}
                      </div>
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
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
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
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {r.deltaShares > 0 ? `+${r.deltaShares}` : r.deltaShares}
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
            {plan.rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 text-xs font-semibold font-mono tabular-nums text-slate-900">
                  <td className="py-3 px-4">Totals</td>
                  <td className="py-3 px-3" />
                  <td className="py-3 px-3 text-right">{formatPkr(plan.currentEquityTotal)}</td>
                  <td className="py-3 px-3 text-right">
                    <div>{formatPkr(totalIdealTargetSum)}</div>
                    <div className="text-[11px] font-normal text-slate-500">
                      Actual Post: {formatPkr(totalActualAfterSum)}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right">{plan.maxDriftPct.toFixed(1)}% max</td>
                  <td className="py-3 px-3" />
                  <td className="py-3 px-3 text-right text-emerald-800">
                    +{formatPkr(plan.totalBuyPkr)}
                    {plan.totalTrimPkr > 0 && (
                      <div className="text-[11px] text-red-700">
                        -{formatPkr(plan.totalTrimPkr)} trim
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    +{plan.rows.filter((r) => r.deltaShares > 0).reduce((s, r) => s + r.deltaShares, 0)} sh
                  </td>
                  <td className="py-3 px-4" />
                </tr>
              </tfoot>
            )}
          </table>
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

      {/* Diversification Advisor (KMI-30 & KSE-100 Shariah) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Shariah Diversification Opportunities (KMI-30 &amp; KSE-100 Shariah)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Top unheld Shariah constituents that close your sector gaps vs PSX benchmark
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 font-mono tabular-nums">
            <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <span>{holdings.length} stocks held · No stock limit</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {diversification.suggestions.map((item) => (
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
                        ·{' '}
                        {item.stock.indexMembership === 'KMI_30'
                          ? 'KMI-30'
                          : item.stock.indexMembership === 'KSE_100_SHARIAH'
                            ? 'KSE-100 Shariah'
                            : 'KMI All-Share'}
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
          ))}
        </div>
      </section>
    </div>
  );
}
