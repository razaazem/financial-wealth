import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react';
import { Calendar, ChevronDown, ChevronUp, Pencil, PieChart, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import type {
  FundAccount,
  FundAccountType,
  FundProvider,
  FundRiskProfile,
  Kmi30Stock,
  MufapFundNav,
  PsxHolding,
} from '../types/portfolio';
import {
  computeFundTaxYearProjections,
  computeMutualFundLookThrough,
  formatPkr,
  matchMufapReferenceForAccount,
} from '../utils/portfolioMath';
import { CHART_HEX_PALETTE, DonutAllocationChart } from './PortfolioCharts';

interface FundsRetirementViewProps {
  funds: FundAccount[];
  mufapNavs: MufapFundNav[];
  mufapSource: 'LIVE_MUFAP' | 'REFERENCE_SNAPSHOT';
  lastSyncedAt?: string;
  syncing: boolean;
  holdings?: PsxHolding[];
  universeMap?: Record<string, Kmi30Stock>;
  onSyncMufap: () => Promise<void>;
  onAddFund: (fund: Omit<FundAccount, 'id' | 'ownerId'>) => Promise<void>;
  onUpdateFund: (fund: FundAccount, preserveManualNav?: boolean) => Promise<void>;
  onDeleteFund: (fundId: string) => Promise<void>;
  onOpenSnapModal: () => void;
}

const PROVIDER_LABELS: Record<FundProvider, string> = {
  PQFT: 'PQFT (Pak-Qatar)',
  MAHAANA: 'Mahaana Wealth',
  OTHER: 'Other AMC',
};

const RISK_LABELS: Record<FundRiskProfile, string> = {
  LOW_RISK_SHARIAH: 'Low-Risk Shariah',
  BALANCED_SHARIAH: 'Balanced Shariah',
  EQUITY_SHARIAH: 'Shariah Equity',
};

export function FundsRetirementView({
  funds,
  mufapNavs,
  mufapSource,
  lastSyncedAt,
  syncing,
  holdings = [],
  universeMap = {},
  onSyncMufap,
  onAddFund,
  onUpdateFund,
  onDeleteFund,
  onOpenSnapModal,
}: FundsRetirementViewProps) {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [provider, setProvider] = useState<FundProvider>('PQFT');
  const [fundName, setFundName] = useState('PQFT Pak-Qatar Islamic Income Fund (Low-Risk Shariah)');
  const [accountType, setAccountType] = useState<FundAccountType>('MUTUAL_FUND');
  const [riskProfile, setRiskProfile] = useState<FundRiskProfile>('LOW_RISK_SHARIAH');
  const [units, setUnits] = useState('');
  const [nav, setNav] = useState(String(mufapNavs[0]?.nav ?? '123.5706'));
  const [investedAmount, setInvestedAmount] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayIso);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Edit Fund State
  const editPanelRef = useRef<HTMLDivElement | null>(null);
  const [editingFundId, setEditingFundId] = useState<string | null>(null);
  const [editProvider, setEditProvider] = useState<FundProvider>('PQFT');
  const [editFundName, setEditFundName] = useState('');
  const [editAccountType, setEditAccountType] = useState<FundAccountType>('MUTUAL_FUND');
  const [editRiskProfile, setEditRiskProfile] = useState<FundRiskProfile>('LOW_RISK_SHARIAH');
  const [editUnits, setEditUnits] = useState('');
  const [editNav, setEditNav] = useState('');
  const [editInvested, setEditInvested] = useState('');
  const [editPurchaseDate, setEditPurchaseDate] = useState(todayIso);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tax-Year Projection State
  const [expandedTaxProjIds, setExpandedTaxProjIds] = useState<Set<string>>(new Set());
  const [customProjectionReturnPct, setCustomProjectionReturnPct] = useState<string>('');

  const [selectedFundCode, setSelectedFundCode] = useState<string>(
    mufapNavs[0]?.fundCode ?? 'PQIIF',
  );
  const [mufapSearch, setMufapSearch] = useState('');
  const [showAllMufap, setShowAllMufap] = useState(false);

  const [selectedPresetCode, setSelectedPresetCode] = useState<string>('');

  function applyMufapPreset(code: string) {
    setSelectedPresetCode(code);
    const match = mufapNavs.find((m) => m.fundCode === code);
    if (!match) return;
    setProvider(match.provider);
    setFundName(match.fundName);
    const catLower = match.category.toLowerCase();
    const nameLower = match.fundName.toLowerCase();
    setAccountType(
      catLower.includes('vps') || nameLower.includes('pension') || nameLower.includes('retirement')
        ? 'RETIREMENT_VPS'
        : 'MUTUAL_FUND',
    );
    setRiskProfile(
      catLower.includes('equity') || nameLower.includes('etf')
        ? 'EQUITY_SHARIAH'
        : catLower.includes('balanced')
          ? 'BALANCED_SHARIAH'
          : 'LOW_RISK_SHARIAH',
    );
    setNav(String(match.nav));
  }

  function handleProviderPreset(nextProvider: FundProvider) {
    setProvider(nextProvider);
    setSelectedPresetCode('');
    if (nextProvider === 'PQFT') {
      setFundName('PQFT Pak-Qatar Islamic Income Fund (Low-Risk Shariah)');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('LOW_RISK_SHARIAH');
      const match = mufapNavs.find((m) => m.fundCode === 'PQIIF');
      if (match) setNav(String(match.nav));
    } else if (nextProvider === 'MAHAANA') {
      setFundName('Mahaana Retirement Plan (VPS - Islamic Money Market)');
      setAccountType('RETIREMENT_VPS');
      setRiskProfile('LOW_RISK_SHARIAH');
      const match = mufapNavs.find((m) => m.fundCode === 'MAHAANA_VPS_MM');
      if (match) setNav(String(match.nav));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const parsedUnits = Number(units);
    const parsedNav = Number(nav);
    const parsedInvested = Number(investedAmount);

    if (!fundName.trim()) {
      setErrorMsg('Fund name is required.');
      return;
    }
    if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
      setErrorMsg('Units must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedNav) || parsedNav <= 0) {
      setErrorMsg('NAV must be greater than 0.');
      return;
    }

    const currentValue = Number((parsedUnits * parsedNav).toFixed(2));
    const safeInvested =
      Number.isFinite(parsedInvested) && parsedInvested > 0 ? parsedInvested : currentValue;

    setSaving(true);
    try {
      await onAddFund({
        provider,
        fundName: fundName.trim(),
        accountType,
        riskProfile,
        units: parsedUnits,
        nav: parsedNav,
        investedAmount: safeInvested,
        currentValue,
        purchaseDate: purchaseDate || todayIso,
        lastUpdatedSource: 'MANUAL',
      });
      setUnits('');
      setInvestedAmount('');
      setSelectedPresetCode('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save fund account.');
    } finally {
      setSaving(false);
    }
  }

  function startEditFund(f: FundAccount) {
    setEditErrorMsg(null);
    setEditingFundId(f.id);
    setEditProvider(f.provider);
    setEditFundName(f.fundName);
    setEditAccountType(f.accountType);
    setEditRiskProfile(f.riskProfile);
    setEditUnits(String(f.units));
    setEditNav(String(f.nav));
    setEditInvested(String(f.investedAmount));
    setEditPurchaseDate(f.purchaseDate || todayIso);
    setTimeout(() => {
      editPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }

  async function handleSaveFundEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingFund) return;
    setEditErrorMsg(null);

    const parsedUnits = Number(editUnits);
    const parsedNav = Number(editNav);
    const parsedInvested = Number(editInvested);

    if (!editFundName.trim()) {
      setEditErrorMsg('Fund name is required.');
      return;
    }
    if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
      setEditErrorMsg('Units must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedNav) || parsedNav <= 0) {
      setEditErrorMsg('NAV must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedInvested) || parsedInvested < 0) {
      setEditErrorMsg('Invested cost cannot be negative.');
      return;
    }

    const updatedValue = Number((parsedUnits * parsedNav).toFixed(2));
    const matchedRef = matchMufapReferenceForAccount(
      { ...editingFund, provider: editProvider, fundName: editFundName.trim() },
      mufapNavs,
    );
    const isUsingMufapNav =
      matchedRef !== undefined && Math.abs(matchedRef.nav - parsedNav) <= 0.0002;

    setSavingEdit(true);
    try {
      await onUpdateFund(
        {
          ...editingFund,
          provider: editProvider,
          fundName: editFundName.trim(),
          accountType: editAccountType,
          riskProfile: editRiskProfile,
          units: Number(parsedUnits.toFixed(4)),
          nav: Number(parsedNav.toFixed(4)),
          investedAmount: Number(parsedInvested.toFixed(2)),
          currentValue: updatedValue,
          purchaseDate: editPurchaseDate || editingFund.purchaseDate || todayIso,
          lastUpdatedSource: isUsingMufapNav ? 'MUFAP_SYNC' : 'MANUAL',
        },
        !isUsingMufapNav,
      );
      setEditingFundId(null);
    } catch (err) {
      setEditErrorMsg(err instanceof Error ? err.message : 'Unable to save fund changes.');
    } finally {
      setSavingEdit(false);
    }
  }

  const editingFund = useMemo(
    () => (editingFundId ? funds.find((f) => f.id === editingFundId) ?? null : null),
    [editingFundId, funds],
  );

  const editingMatchedMufap = useMemo(() => {
    if (!editingFund) return undefined;
    return matchMufapReferenceForAccount(
      { ...editingFund, provider: editProvider, fundName: editFundName.trim() },
      mufapNavs,
    );
  }, [editingFund, editProvider, editFundName, mufapNavs]);

  const totalCurrent = funds.reduce((s, f) => s + f.currentValue, 0);
  const totalInvested = funds.reduce((s, f) => s + f.investedAmount, 0);
  const totalReturn = totalCurrent - totalInvested;
  const totalReturnPct = totalInvested > 0 ? (totalReturn / totalInvested) * 100 : 0;

  const pqftFunds = useMemo(() => funds.filter((f) => f.provider === 'PQFT'), [funds]);
  const pqftCurrent = pqftFunds.reduce((s, f) => s + f.currentValue, 0);
  const pqftInvested = pqftFunds.reduce((s, f) => s + f.investedAmount, 0);
  const pqftGain = pqftCurrent - pqftInvested;
  const pqftPct = pqftInvested > 0 ? (pqftGain / pqftInvested) * 100 : 0;

  const mahaanaFunds = useMemo(() => funds.filter((f) => f.provider === 'MAHAANA'), [funds]);
  const mahaanaCurrent = mahaanaFunds.reduce((s, f) => s + f.currentValue, 0);
  const mahaanaInvested = mahaanaFunds.reduce((s, f) => s + f.investedAmount, 0);
  const mahaanaGain = mahaanaCurrent - mahaanaInvested;
  const mahaanaPct = mahaanaInvested > 0 ? (mahaanaGain / mahaanaInvested) * 100 : 0;

  const selectedFund =
    mufapNavs.find((m) => m.fundCode === selectedFundCode) ?? mufapNavs[0];

  const selectedFundSlices = useMemo(
    () =>
      (selectedFund?.assetAllocation ?? []).map((slice, idx) => ({
        label: slice.label,
        value: slice.pct,
        pct: slice.pct,
        color: CHART_HEX_PALETTE[idx % CHART_HEX_PALETTE.length],
      })),
    [selectedFund],
  );

  const latestMufapDate = useMemo(() => {
    let best = '';
    for (const m of mufapNavs) {
      if (m.validityDate && m.validityDate > best) best = m.validityDate;
    }
    return best || new Date().toISOString().slice(0, 10);
  }, [mufapNavs]);

  const filteredMufapRows = useMemo(() => {
    const q = mufapSearch.trim().toLowerCase();
    const list = q
      ? mufapNavs.filter(
          (m) =>
            m.fundName.toLowerCase().includes(q) ||
            m.fundCode.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q),
        )
      : mufapNavs;
    return showAllMufap || q ? list : list.slice(0, 30);
  }, [mufapNavs, mufapSearch, showAllMufap]);

  const lookThrough = useMemo(
    () => computeMutualFundLookThrough(funds, mufapNavs, holdings, universeMap),
    [funds, mufapNavs, holdings, universeMap],
  );

  const combinedAssetSlices = useMemo(
    () =>
      lookThrough.combinedAssetMix.map((slice, idx) => ({
        label: slice.label,
        value: slice.pct,
        pct: slice.pct,
        color: CHART_HEX_PALETTE[idx % CHART_HEX_PALETTE.length],
      })),
    [lookThrough.combinedAssetMix],
  );

  const customProjRate =
    customProjectionReturnPct.trim() !== '' && Number.isFinite(Number(customProjectionReturnPct))
      ? Number(customProjectionReturnPct)
      : undefined;

  const fundProjectionsById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeFundTaxYearProjections>>();
    for (const f of funds) {
      map.set(f.id, computeFundTaxYearProjections(f, mufapNavs, customProjRate));
    }
    return map;
  }, [funds, mufapNavs, customProjRate]);

  const aggregateTaxMilestones = useMemo(() => {
    if (funds.length === 0) return [];
    const first = fundProjectionsById.get(funds[0].id);
    if (!first) return [];
    return first.milestones.map((m, idx) => {
      let projectedValue = 0;
      let projectedProfitSincePurchase = 0;
      let projectedAnnualGain = 0;
      for (const f of funds) {
        const proj = fundProjectionsById.get(f.id);
        const step = proj?.milestones[idx];
        if (step) {
          projectedValue += step.projectedValue;
          projectedProfitSincePurchase += step.projectedProfitSincePurchase;
          projectedAnnualGain += step.projectedAnnualGain;
        }
      }
      return {
        taxYearLabel: m.taxYearLabel,
        juneDate: m.juneDate,
        julyReturnDate: m.julyReturnDate,
        projectedValue: Number(projectedValue.toFixed(2)),
        projectedProfitSincePurchase: Number(projectedProfitSincePurchase.toFixed(2)),
        projectedAnnualGain: Number(projectedAnnualGain.toFixed(2)),
      };
    });
  }, [funds, fundProjectionsById]);

  function toggleTaxProjRow(fundId: string) {
    setExpandedTaxProjIds((prev) => {
      const next = new Set(prev);
      if (next.has(fundId)) next.delete(fundId);
      else next.add(fundId);
      return next;
    });
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          data-testid="funds-summary-mufap-card"
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Total Mutual Funds &amp; Retirement
            </span>
            <span
              data-testid="mufap-live-badge"
              className={`text-[11px] font-medium px-2 py-0.5 rounded whitespace-nowrap ${
                mufapSource === 'LIVE_MUFAP'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {mufapSource === 'LIVE_MUFAP' ? 'Live MUFAP NAV' : 'MUFAP Reference'}
            </span>
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(totalCurrent)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              totalReturn >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            Total Gain: {totalReturn >= 0 ? '+' : ''}
            {formatPkr(totalReturn)} ({totalReturnPct >= 0 ? '+' : ''}
            {totalReturnPct.toFixed(2)}%)
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-0.5">
            <span className="text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
              Invested: {formatPkr(totalInvested)} · <span className="text-slate-700">{latestMufapDate}</span>
            </span>
            <button
              type="button"
              disabled={syncing}
              onClick={onSyncMufap}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline disabled:opacity-50 shrink-0 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Updating...' : 'Refresh NAV'}</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              PQFT Low-Risk Shariah Balance
            </span>
            {pqftFunds.length > 0 && (
              <button
                type="button"
                onClick={() => startEditFund(pqftFunds[0])}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline shrink-0"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(pqftCurrent)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              pqftGain >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {pqftFunds.length > 0
              ? `PQFT Gain: ${pqftGain >= 0 ? '+' : ''}${formatPkr(pqftGain)} (${pqftPct >= 0 ? '+' : ''}${pqftPct.toFixed(2)}%)`
              : 'Pak-Qatar Islamic Mutual Funds'}
          </div>
          <div className="text-xs text-slate-500">
            {pqftFunds.length > 0
              ? `${pqftFunds.length} PQFT account${pqftFunds.length === 1 ? '' : 's'} · Invested ${formatPkr(pqftInvested)}`
              : 'Pak-Qatar Islamic Mutual Funds'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Mahaana Retirement Plan (VPS)
            </span>
            {mahaanaFunds.length > 0 && (
              <button
                type="button"
                onClick={() => startEditFund(mahaanaFunds[0])}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline shrink-0"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(mahaanaCurrent)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              mahaanaGain >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {mahaanaFunds.length > 0
              ? `Mahaana Gain: ${mahaanaGain >= 0 ? '+' : ''}${formatPkr(mahaanaGain)} (${mahaanaPct >= 0 ? '+' : ''}${mahaanaPct.toFixed(2)}%)`
              : 'No Mahaana VPS funds yet'}
          </div>
          <div className="text-xs text-slate-500">
            {mahaanaFunds.length > 0
              ? `${mahaanaFunds.length} Mahaana account${mahaanaFunds.length === 1 ? '' : 's'} · Invested ${formatPkr(mahaanaInvested)}`
              : 'Mahaana Islamic Retirement Sub-Funds'}
          </div>
        </div>
      </section>

      {/* Add Fund / Upload Snap */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Add Mutual Fund or Retirement Account
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track PQFT, Mahaana VPS, Meezan Tahaffuz Pension, and NBP Islamic funds with automatic MUFAP NAV revaluation
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Quick-fill MUFAP Mutual or Pension Fund"
              data-testid="mufap-preset-select"
              value={selectedPresetCode}
              onChange={(e) => applyMufapPreset(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg max-w-[260px]"
            >
              <option value="">Quick-fill Live MUFAP Fund ({mufapNavs.length})...</option>
              {mufapNavs.slice(0, 80).map((m) => (
                <option key={m.fundCode} value={m.fundCode}>
                  {m.fundCode} — {m.fundName} (NAV {m.nav.toFixed(4)})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload PQFT / Mahaana Snap</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label htmlFor="fund-provider" className="block text-xs font-medium text-slate-700 mb-1">
              Provider
            </label>
            <select
              id="fund-provider"
              value={provider}
              onChange={(e) => handleProviderPreset(e.target.value as FundProvider)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="PQFT">PQFT (Pak-Qatar)</option>
              <option value="MAHAANA">Mahaana Retirement</option>
              <option value="OTHER">Other Shariah AMC / VPS</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="fund-name" className="block text-xs font-medium text-slate-700 mb-1">
              Fund / Plan Name
            </label>
            <input
              id="fund-name"
              type="text"
              value={fundName}
              onChange={(e) => setFundName(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="fund-units" className="block text-xs font-medium text-slate-700 mb-1">
              Units
            </label>
            <input
              id="fund-units"
              type="number"
              step="any"
              min="0.0001"
              placeholder="e.g. 2500"
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="fund-nav" className="block text-xs font-medium text-slate-700 mb-1">
              NAV (PKR)
            </label>
            <input
              id="fund-nav"
              type="number"
              step="any"
              min="0.0001"
              value={nav}
              onChange={(e) => setNav(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="fund-invested" className="block text-xs font-medium text-slate-700 mb-1">
              Invested Cost (PKR)
            </label>
            <input
              id="fund-invested"
              type="number"
              step="any"
              min="0"
              placeholder="Optional"
              value={investedAmount}
              onChange={(e) => setInvestedAmount(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <label className="inline-flex items-center gap-1.5">
                <span>Purchase Date:</span>
                <input
                  id="fund-purchase-date"
                  data-testid="fund-purchase-date-input"
                  type="date"
                  aria-label="Purchase Date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="px-2 py-1 font-mono bg-slate-50 border border-slate-200 rounded"
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Account:</span>
                <select
                  aria-label="Account Type"
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as FundAccountType)}
                  className="px-2 py-1 bg-slate-50 border border-slate-200 rounded"
                >
                  <option value="MUTUAL_FUND">Mutual Fund</option>
                  <option value="RETIREMENT_VPS">Retirement VPS</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Profile:</span>
                <select
                  aria-label="Risk Profile"
                  value={riskProfile}
                  onChange={(e) => setRiskProfile(e.target.value as FundRiskProfile)}
                  className="px-2 py-1 bg-slate-50 border border-slate-200 rounded"
                >
                  <option value="LOW_RISK_SHARIAH">Low-Risk Shariah</option>
                  <option value="BALANCED_SHARIAH">Balanced Shariah</option>
                  <option value="EQUITY_SHARIAH">Shariah Equity</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Add Fund Account'}</span>
            </button>
          </div>
        </form>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Active Accounts Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Mutual Fund & Retirement Accounts
          </h2>
          <span className="text-xs text-slate-500">
            {funds.length} tracked account{funds.length === 1 ? '' : 's'}
          </span>
        </div>

        {editingFund && (
          <div
            ref={editPanelRef}
            data-testid="edit-fund-panel"
            className="p-5 bg-emerald-50/60 border-b border-emerald-200 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Edit Fund / Retirement Account — {editingFund.fundName}
                </h3>
                <p className="text-xs text-slate-600">
                  Update units, NAV, invested cost, or account classification and save directly to your portfolio.
                </p>
              </div>
              {editingMatchedMufap && (
                <button
                  type="button"
                  onClick={() => setEditNav(String(editingMatchedMufap.nav))}
                  className="text-xs font-medium text-emerald-800 bg-white border border-emerald-200 px-3 py-1.5 rounded-lg hover:bg-emerald-50"
                >
                  Use Live MUFAP NAV ({editingMatchedMufap.nav.toFixed(4)})
                </button>
              )}
            </div>

            <form
              onSubmit={handleSaveFundEdit}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
            >
              <div>
                <label htmlFor="edit-fund-provider" className="block text-xs font-medium text-slate-700 mb-1">
                  Provider
                </label>
                <select
                  id="edit-fund-provider"
                  value={editProvider}
                  onChange={(e) => setEditProvider(e.target.value as FundProvider)}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="PQFT">PQFT (Pak-Qatar)</option>
                  <option value="MAHAANA">Mahaana Retirement</option>
                  <option value="OTHER">Other Shariah AMC / VPS</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="edit-fund-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Fund / Plan Name
                </label>
                <input
                  id="edit-fund-name"
                  type="text"
                  value={editFundName}
                  onChange={(e) => setEditFundName(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-fund-units" className="block text-xs font-medium text-slate-700 mb-1">
                  Units
                </label>
                <input
                  id="edit-fund-units"
                  type="number"
                  step="any"
                  min="0.0001"
                  value={editUnits}
                  onChange={(e) => setEditUnits(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-fund-nav" className="block text-xs font-medium text-slate-700 mb-1">
                  NAV (PKR)
                </label>
                <input
                  id="edit-fund-nav"
                  type="number"
                  step="any"
                  min="0.0001"
                  value={editNav}
                  onChange={(e) => setEditNav(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-fund-invested" className="block text-xs font-medium text-slate-700 mb-1">
                  Invested Cost (PKR)
                </label>
                <input
                  id="edit-fund-invested"
                  type="number"
                  step="any"
                  min="0"
                  value={editInvested}
                  onChange={(e) => setEditInvested(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <span>Purchase Date:</span>
                    <input
                      type="date"
                      aria-label="Edit Purchase Date"
                      value={editPurchaseDate}
                      onChange={(e) => setEditPurchaseDate(e.target.value)}
                      className="px-2 py-1 font-mono bg-white border border-slate-300 rounded"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Account:</span>
                    <select
                      aria-label="Edit Account Type"
                      value={editAccountType}
                      onChange={(e) => setEditAccountType(e.target.value as FundAccountType)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded"
                    >
                      <option value="MUTUAL_FUND">Mutual Fund</option>
                      <option value="RETIREMENT_VPS">Retirement VPS</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Profile:</span>
                    <select
                      aria-label="Edit Risk Profile"
                      value={editRiskProfile}
                      onChange={(e) => setEditRiskProfile(e.target.value as FundRiskProfile)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded"
                    >
                      <option value="LOW_RISK_SHARIAH">Low-Risk Shariah</option>
                      <option value="BALANCED_SHARIAH">Balanced Shariah</option>
                      <option value="EQUITY_SHARIAH">Shariah Equity</option>
                    </select>
                  </label>
                  <span className="font-mono tabular-nums text-slate-700">
                    Updated Value:{' '}
                    <strong className="text-slate-900">
                      {formatPkr((Number(editUnits) || 0) * (Number(editNav) || 0))}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFundId(null);
                      setEditErrorMsg(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    data-testid="save-fund-edit-btn"
                    className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>

            {editErrorMsg && (
              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {editErrorMsg}
              </p>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Provider & Fund</th>
                <th className="py-3 px-4">Purchased On</th>
                <th className="py-3 px-4 text-right">Units</th>
                <th className="py-3 px-4 text-right">NAV</th>
                <th className="py-3 px-4 text-right">Invested</th>
                <th className="py-3 px-4 text-right">Current Value</th>
                <th className="py-3 px-4 text-right">Profit / Loss</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {funds.map((f) => {
                const gain = f.currentValue - f.investedAmount;
                const pct = f.investedAmount > 0 ? (gain / f.investedAmount) * 100 : 0;
                const isEditingRow = editingFundId === f.id;
                const proj = fundProjectionsById.get(f.id);
                const isExpanded = expandedTaxProjIds.has(f.id);

                return (
                  <Fragment key={f.id}>
                    <tr
                      className={`transition-colors ${isEditingRow ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{f.fundName}</div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span>{PROVIDER_LABELS[f.provider]}</span>
                          <span>·</span>
                          <span>
                            {f.accountType === 'RETIREMENT_VPS' ? 'Retirement VPS' : 'Mutual Fund'}
                          </span>
                          <span>·</span>
                          <span>{RISK_LABELS[f.riskProfile]}</span>
                          <span>·</span>
                          <span
                            className={
                              f.lastUpdatedSource === 'MUFAP_SYNC'
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-500'
                            }
                          >
                            {f.lastUpdatedSource === 'MUFAP_SYNC'
                              ? 'Auto-synced MUFAP'
                              : f.lastUpdatedSource}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{proj?.purchaseDate || f.purchaseDate || '2026-01-01'}</div>
                        <div className="text-[11px] text-slate-500">
                          {proj ? `${proj.daysHeld} days held` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {f.units.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {f.nav.toFixed(4)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatPkr(f.investedAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatPkr(f.currentValue)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          gain >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {gain >= 0 ? '+' : ''}
                        {formatPkr(gain)} ({pct >= 0 ? '+' : ''}
                        {pct.toFixed(1)}%)
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`toggle-tax-proj-${f.id}`}
                            onClick={() => toggleTaxProjRow(f.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                            title="Show Annual June / July Tax Return Value Projections"
                          >
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Tax Years</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${f.fundName}`}
                            data-testid={`edit-fund-${f.id}`}
                            onClick={() => startEditFund(f)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 hover:text-slate-900"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${f.fundName}`}
                            onClick={() => onDeleteFund(f.id)}
                            className="p-2 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && proj && (
                      <tr data-testid={`fund-tax-proj-row-${f.id}`} className="bg-slate-50/80">
                        <td colSpan={8} className="px-6 py-4">
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900">
                                {f.fundName} — Annual June 30 / July 1 Tax Return Value Projection (@ {proj.annualReturnRatePct.toFixed(1)}% / yr)
                              </span>
                              <span className="font-mono tabular-nums text-slate-600">
                                Units on {proj.purchaseDate}: {f.units.toLocaleString()} · Invested {formatPkr(proj.investedAmount)} · Now {formatPkr(proj.currentValue)}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                              {proj.milestones.map((m) => (
                                <div
                                  key={m.juneDate}
                                  className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1"
                                >
                                  <div className="font-semibold text-emerald-900">{m.taxYearLabel}</div>
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    Return Filing: {m.julyReturnDate}
                                  </div>
                                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                                    {formatPkr(m.projectedValue)}
                                  </div>
                                  <div className="text-[11px] font-mono tabular-nums text-emerald-700">
                                    Gain: {m.projectedProfitSincePurchase >= 0 ? '+' : ''}
                                    {formatPkr(m.projectedProfitSincePurchase)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Portfolio-Wide Annual June / July Tax Return Projections */}
      {funds.length > 0 && aggregateTaxMilestones.length > 0 && (
        <section
          data-testid="funds-tax-year-projections"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Annual June 30 / July 1 Tax Return Value Projections (Mutual &amp; Pension Funds)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Track invested cost on purchase date, today&apos;s value, and projected closing wealth for FBR June/July tax filings
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <span>Override Annual Return %:</span>
              <input
                data-testid="tax-projection-return-input"
                type="number"
                step="0.5"
                min="-20"
                max="60"
                placeholder="Live MUFAP Avg"
                value={customProjectionReturnPct}
                onChange={(e) => setCustomProjectionReturnPct(e.target.value)}
                className="w-28 h-8 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Pakistan Tax Year</th>
                  <th className="py-2.5 px-4">June 30 Closing / July Return Date</th>
                  <th className="py-2.5 px-4 text-right">Invested Capital</th>
                  <th className="py-2.5 px-4 text-right">Projected Tax-Year Value</th>
                  <th className="py-2.5 px-4 text-right">Annual Step Gain</th>
                  <th className="py-2.5 px-4 text-right">Total Profit Since Purchase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {aggregateTaxMilestones.map((m) => (
                  <tr key={m.juneDate} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{m.taxYearLabel}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                      {m.juneDate} · Return {m.julyReturnDate}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatPkr(totalInvested)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatPkr(m.projectedValue)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      +{formatPkr(m.projectedAnnualGain)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                        m.projectedProfitSincePurchase >= 0 ? 'text-emerald-800' : 'text-red-700'
                      }`}
                    >
                      {m.projectedProfitSincePurchase >= 0 ? '+' : ''}
                      {formatPkr(m.projectedProfitSincePurchase)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Mutual Fund Holdings % Breakdown & Look-Through Explorer */}
      {selectedFund && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <PieChart className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Mutual Fund Holdings Breakdown (%)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Inspect underlying Sukuk, Islamic banks, and KMI-30 stocks held inside MUFAP Shariah funds
                  </p>
                </div>
              </div>

              <select
                aria-label="Inspect MUFAP fund holdings"
                value={selectedFund.fundCode}
                onChange={(e) => setSelectedFundCode(e.target.value)}
                className="h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg w-full sm:w-auto sm:max-w-[270px]"
              >
                {mufapNavs.slice(0, 60).map((m) => (
                  <option key={m.fundCode} value={m.fundCode}>
                    {m.fundCode} — {m.fundName}
                  </option>
                ))}
              </select>
            </div>

            {/* Fund Meta Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono tabular-nums">
              <div>
                <div className="text-slate-500 font-sans">Live NAV / Unit</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  PKR {selectedFund.nav.toFixed(4)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">1Y / YTD Return</div>
                <div
                  className={`font-semibold mt-0.5 ${
                    (selectedFund.oneYearReturnPct ?? selectedFund.ytdReturnPct) >= 0
                      ? 'text-emerald-800'
                      : 'text-red-700'
                  }`}
                >
                  {(selectedFund.oneYearReturnPct ?? selectedFund.ytdReturnPct) >= 0 ? '+' : ''}
                  {(selectedFund.oneYearReturnPct ?? selectedFund.ytdReturnPct).toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">NAV Date</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {selectedFund.validityDate}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">Expense / AUM</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {selectedFund.expenseRatioPct !== undefined
                    ? `${selectedFund.expenseRatioPct.toFixed(2)}%`
                    : 'MUFAP Live'}
                  {selectedFund.aumBln ? ` · ${selectedFund.aumBln.toFixed(1)}B` : ''}
                </div>
              </div>
            </div>

            {selectedFundSlices.length > 0 && (
              <DonutAllocationChart
                title={`${selectedFund.fundCode} Asset Class Mix`}
                subtitle={selectedFund.category}
                centerLabel="Allocation"
                centerValue="100%"
                slices={selectedFundSlices}
              />
            )}

            {/* Top Underlying Holdings (%) */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>Top Underlying Holdings / Issuers (%)</span>
                <span className="text-slate-500 font-normal">Share of Fund AUM</span>
              </div>
              <div className="space-y-2" data-testid="fund-top-holdings-list">
                {(selectedFund.topHoldings ?? []).map((th) => (
                  <div key={`${selectedFund.fundCode}-${th.name}`} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-slate-900">{th.name}</span>
                        <span className="text-slate-500 ml-1.5">· {th.sector}</span>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-emerald-800 shrink-0">
                        {th.pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-700 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(4, th.pct * 2.5))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-4">
              {combinedAssetSlices.length > 0 ? (
                <DonutAllocationChart
                  title="Your Funds Underlying Asset Mix"
                  subtitle="Combined PQFT & Mahaana look-through exposure"
                  centerLabel="Funds Value"
                  centerValue={formatPkr(totalCurrent)}
                  slices={combinedAssetSlices}
                  stacked
                />
              ) : (
                <div className="py-8 text-center text-xs text-slate-500">
                  Add a mutual fund or retirement account above to inspect your combined underlying exposure.
                </div>
              )}
            </div>

            {lookThrough.lookThroughStocks.length > 0 && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Combined Stock Exposure (Direct + Equity Funds)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Total look-through weight across direct PSX shares & Shariah equity funds
                  </p>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {lookThrough.lookThroughStocks.slice(0, 6).map((item) => (
                    <div
                      key={item.symbol}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">{item.symbol}</span>
                        <span className="text-slate-500 ml-1.5 font-mono tabular-nums">
                          {item.fundIndirectValue > 0
                            ? `Direct ${formatPkr(item.directValue)} + Fund ${formatPkr(item.fundIndirectValue)}`
                            : `Direct ${formatPkr(item.directValue)}`}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-emerald-800 shrink-0">
                        {item.combinedWeightPct.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* MUFAP Live NAV Feed */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live MUFAP Shariah Mutual Fund &amp; VPS NAV Feed ({mufapNavs.length} Funds)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Source:{' '}
              {mufapSource === 'LIVE_MUFAP'
                ? `Real-Time MUFAP Sync (${latestMufapDate}${lastSyncedAt ? ` · synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''})`
                : 'Cached MUFAP Reference Snapshot'}{' '}
              · Click any row to inspect holdings
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search live MUFAP funds"
              placeholder="Search PQFT, Mahaana, Meezan, NBP..."
              value={mufapSearch}
              onChange={(e) => setMufapSearch(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <button
              type="button"
              disabled={syncing}
              onClick={onSyncMufap}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Syncing MUFAP...' : 'Sync MUFAP NAVs'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Fund</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">NAV (PKR)</th>
                <th className="py-3 px-4 text-right">1Y / YTD Return</th>
                <th className="py-3 px-4 text-right">Top Holding</th>
                <th className="py-3 px-4 text-right">Validity Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMufapRows.map((m) => {
                const isSelected = selectedFund?.fundCode === m.fundCode;
                const leadHolding = m.topHoldings?.[0];
                const retPct = m.oneYearReturnPct ?? m.ytdReturnPct;
                return (
                  <tr
                    key={m.fundCode}
                    onClick={() => setSelectedFundCode(m.fundCode)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      <button
                        type="button"
                        onClick={() => setSelectedFundCode(m.fundCode)}
                        className="text-left hover:underline"
                      >
                        {m.fundName}
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{m.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {m.nav.toFixed(4)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                        retPct > 0
                          ? 'text-emerald-700'
                          : retPct < 0
                            ? 'text-red-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {retPct !== 0
                        ? `${retPct > 0 ? '+' : ''}${retPct.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      {leadHolding ? `${leadHolding.symbol ?? leadHolding.sector} (${leadHolding.pct.toFixed(0)}%)` : 'MUFAP Live'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                      {m.validityDate}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!mufapSearch.trim() && mufapNavs.length > 30 && (
          <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {filteredMufapRows.length} of {mufapNavs.length} live MUFAP Islamic mutual &amp; pension funds
            </span>
            <button
              type="button"
              onClick={() => setShowAllMufap((prev) => !prev)}
              className="font-medium text-emerald-800 hover:underline"
            >
              {showAllMufap ? 'Show Top 30' : `Show All ${mufapNavs.length} MUFAP Funds`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
