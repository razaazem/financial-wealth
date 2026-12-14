import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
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
  computeAggregateFundsReturnMetrics,
  computeFundReturnMetrics,
  computeFundTaxYearProjections,
  computeMutualFundLookThrough,
  formatPkr,
  isTakafulOrFlexiPlanName,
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
  PQFT: 'PQFT / Mutual',
  MAHAANA: 'Mahaana / VPS',
  OTHER: 'Mutual / Pension Fund',
};

const RISK_LABELS: Record<FundRiskProfile, string> = {
  LOW_RISK_SHARIAH: 'Low-Risk Shariah',
  BALANCED_SHARIAH: 'Medium-Risk Balanced',
  EQUITY_SHARIAH: 'High-Risk Equity',
};

type FundCategoryChoice =
  | 'LOW_RISK'
  | 'MEDIUM_RISK'
  | 'HIGH_RISK'
  | 'RETIREMENT_VPS'
  | 'TAKAFUL_FLEXI'
  | 'OTHER';

function deriveCategoryChoice(
  provider: FundProvider,
  accountType: FundAccountType,
  riskProfile: FundRiskProfile,
  name: string,
): FundCategoryChoice {
  if (isTakafulOrFlexiPlanName(name)) return 'TAKAFUL_FLEXI';
  if (accountType === 'RETIREMENT_VPS' || provider === 'MAHAANA') return 'RETIREMENT_VPS';
  if (riskProfile === 'EQUITY_SHARIAH') return 'HIGH_RISK';
  if (riskProfile === 'BALANCED_SHARIAH') return 'MEDIUM_RISK';
  if (provider === 'PQFT') return 'LOW_RISK';
  return 'LOW_RISK';
}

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

  const [categoryChoice, setCategoryChoice] = useState<FundCategoryChoice>('LOW_RISK');
  const [provider, setProvider] = useState<FundProvider>('PQFT');
  const [fundName, setFundName] = useState('Shariah Islamic Income Fund (Low-Risk)');
  const [accountType, setAccountType] = useState<FundAccountType>('MUTUAL_FUND');
  const [riskProfile, setRiskProfile] = useState<FundRiskProfile>('LOW_RISK_SHARIAH');
  const [units, setUnits] = useState('');
  const [nav, setNav] = useState(String(mufapNavs[0]?.nav ?? '123.5706'));
  const [currentValueInput, setCurrentValueInput] = useState('');
  const [investedAmount, setInvestedAmount] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayIso);
  const [mufapFundCode, setMufapFundCode] = useState('');
  const [manualNavLocked, setManualNavLocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Edit Fund State
  const editPanelRef = useRef<HTMLDivElement | null>(null);
  const [editingFundId, setEditingFundId] = useState<string | null>(null);
  const [editCategoryChoice, setEditCategoryChoice] = useState<FundCategoryChoice>('LOW_RISK');
  const [editProvider, setEditProvider] = useState<FundProvider>('PQFT');
  const [editFundName, setEditFundName] = useState('');
  const [editAccountType, setEditAccountType] = useState<FundAccountType>('MUTUAL_FUND');
  const [editRiskProfile, setEditRiskProfile] = useState<FundRiskProfile>('LOW_RISK_SHARIAH');
  const [editUnits, setEditUnits] = useState('');
  const [editNav, setEditNav] = useState('');
  const [editCurrentValueInput, setEditCurrentValueInput] = useState('');
  const [editInvested, setEditInvested] = useState('');
  const [editPurchaseDate, setEditPurchaseDate] = useState(todayIso);
  const [editMufapFundCode, setEditMufapFundCode] = useState('');
  const [editManualNavLocked, setEditManualNavLocked] = useState(false);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tax-Year Projection State
  const [expandedTaxProjIds, setExpandedTaxProjIds] = useState<Set<string>>(new Set());
  const [customProjectionReturnPct, setCustomProjectionReturnPct] = useState<string>('');

  const addFormRef = useRef<HTMLElement | null>(null);
  const unitsInputRef = useRef<HTMLInputElement | null>(null);
  const directoryRef = useRef<HTMLElement | null>(null);

  const [selectedFundCode, setSelectedFundCode] = useState<string>(
    mufapNavs[0]?.fundCode ?? 'PQIIF',
  );
  const [mufapSearch, setMufapSearch] = useState('');
  const [mufapScope, setMufapScope] = useState<'ALL' | 'SHARIAH' | 'CONVENTIONAL'>('ALL');
  const [mufapCategoryFilter, setMufapCategoryFilter] = useState<
    'ALL' | 'MM_INCOME' | 'EQUITY_ETF' | 'VPS' | 'ALLOC_OTHER'
  >('ALL');
  const [showAllMufap, setShowAllMufap] = useState(false);

  const [selectedPresetCode, setSelectedPresetCode] = useState<string>('');

  function applyMufapPreset(code: string, scrollToForm = false) {
    setSelectedPresetCode(code);
    const match = mufapNavs.find((m) => m.fundCode === code);
    if (!match) return;
    setProvider(match.provider);
    setFundName(match.fundName);
    const catLower = match.category.toLowerCase();
    const nameLower = match.fundName.toLowerCase();
    const nextAcct: FundAccountType =
      catLower.includes('vps') || nameLower.includes('pension') || nameLower.includes('retirement')
        ? 'RETIREMENT_VPS'
        : 'MUTUAL_FUND';
    const nextRisk: FundRiskProfile =
      catLower.includes('equity') || nameLower.includes('etf')
        ? 'EQUITY_SHARIAH'
        : catLower.includes('balanced') || catLower.includes('asset allocation')
          ? 'BALANCED_SHARIAH'
          : 'LOW_RISK_SHARIAH';
    setAccountType(nextAcct);
    setRiskProfile(nextRisk);
    setCategoryChoice(deriveCategoryChoice(match.provider, nextAcct, nextRisk, match.fundName));
    setMufapFundCode(match.fundCode);
    setManualNavLocked(false);
    setNav(String(match.nav));
    const parsedU = Number(units);
    if (Number.isFinite(parsedU) && parsedU > 0) {
      setCurrentValueInput(String(Number((parsedU * match.nav).toFixed(2))));
    }
    if (scrollToForm) {
      setTimeout(() => {
        addFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        unitsInputRef.current?.focus();
      }, 30);
    }
  }

  function handleCategoryChoiceChange(nextChoice: FundCategoryChoice) {
    setCategoryChoice(nextChoice);
    setSelectedPresetCode('');
    if (nextChoice === 'LOW_RISK') {
      setProvider('PQFT');
      setFundName('Shariah Islamic Income Fund (Low-Risk)');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('LOW_RISK_SHARIAH');
      setManualNavLocked(false);
      const match = mufapNavs.find((m) => m.fundCode === 'PQIIF');
      if (match) {
        setMufapFundCode(match.fundCode);
        setNav(String(match.nav));
      }
    } else if (nextChoice === 'MEDIUM_RISK') {
      setProvider('OTHER');
      setFundName('Shariah Balanced / Asset Allocation Fund (Medium-Risk)');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('BALANCED_SHARIAH');
      setManualNavLocked(false);
    } else if (nextChoice === 'HIGH_RISK') {
      setProvider('OTHER');
      setFundName('Meezan Islamic Fund (High-Risk Shariah Equity)');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('EQUITY_SHARIAH');
      setManualNavLocked(false);
      const match = mufapNavs.find((m) => m.fundCode === 'MIF');
      if (match) {
        setMufapFundCode(match.fundCode);
        setNav(String(match.nav));
      }
    } else if (nextChoice === 'RETIREMENT_VPS') {
      setProvider('MAHAANA');
      setFundName('Mahaana Retirement Plan — Islamic Money Market VPS');
      setAccountType('RETIREMENT_VPS');
      setRiskProfile('LOW_RISK_SHARIAH');
      setManualNavLocked(false);
      const match = mufapNavs.find((m) => m.fundCode === 'MAHAANA_VPS_MM');
      if (match) {
        setMufapFundCode(match.fundCode);
        setNav(String(match.nav));
      }
    } else if (nextChoice === 'TAKAFUL_FLEXI') {
      setProvider('PQFT');
      setFundName('Mahana Bachat Takaful Flexi Plan-Silver');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('LOW_RISK_SHARIAH');
      setMufapFundCode('');
      setManualNavLocked(true);
      const u = Number(units);
      const curVal = Number(currentValueInput) || Number(investedAmount);
      if (u > 0 && curVal > 0) {
        setNav((curVal / u).toFixed(4));
      } else {
        setNav('891.9590');
      }
    } else {
      setProvider('OTHER');
      setAccountType('MUTUAL_FUND');
      setRiskProfile('LOW_RISK_SHARIAH');
      setManualNavLocked(false);
    }
  }

  function handleUnitsInputChange(val: string) {
    setUnits(val);
    const u = Number(val);
    const curVal = Number(currentValueInput);
    const n = Number(nav);
    if (Number.isFinite(u) && u > 0) {
      if (categoryChoice === 'TAKAFUL_FLEXI' && Number.isFinite(curVal) && curVal > 0) {
        setNav((curVal / u).toFixed(4));
      } else if (Number.isFinite(n) && n > 0) {
        setCurrentValueInput((u * n).toFixed(2));
      }
    }
  }

  function handleNavInputChange(val: string) {
    setNav(val);
    const n = Number(val);
    const u = Number(units);
    if (Number.isFinite(n) && n > 0 && Number.isFinite(u) && u > 0) {
      setCurrentValueInput((u * n).toFixed(2));
    }
  }

  function handleCurrentValueInputChange(val: string) {
    setCurrentValueInput(val);
    const curVal = Number(val);
    const u = Number(units);
    if (Number.isFinite(curVal) && curVal > 0 && Number.isFinite(u) && u > 0) {
      setNav((curVal / u).toFixed(4));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const parsedUnits = Number(units);
    const parsedCurrentOverride = Number(currentValueInput);
    let parsedNav = Number(nav);
    const parsedInvested = Number(investedAmount);

    if (!fundName.trim()) {
      setErrorMsg('Fund name is required.');
      return;
    }
    if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
      setErrorMsg('Units must be greater than 0.');
      return;
    }

    if (Number.isFinite(parsedCurrentOverride) && parsedCurrentOverride > 0) {
      parsedNav = Number((parsedCurrentOverride / parsedUnits).toFixed(4));
    }
    if (!Number.isFinite(parsedNav) || parsedNav <= 0) {
      setErrorMsg('NAV or Current Value must be greater than 0.');
      return;
    }

    const currentValue =
      Number.isFinite(parsedCurrentOverride) && parsedCurrentOverride > 0
        ? Number(parsedCurrentOverride.toFixed(2))
        : Number((parsedUnits * parsedNav).toFixed(2));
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
        lastUpdatedSource: manualNavLocked ? 'MANUAL' : 'MUFAP_SYNC',
        mufapFundCode: mufapFundCode || undefined,
        manualNavLocked,
      });
      setUnits('');
      setCurrentValueInput('');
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
    setEditCategoryChoice(
      deriveCategoryChoice(f.provider, f.accountType, f.riskProfile, f.fundName),
    );
    setEditProvider(f.provider);
    setEditFundName(f.fundName);
    setEditAccountType(f.accountType);
    setEditRiskProfile(f.riskProfile);
    setEditUnits(String(f.units));
    setEditNav(String(f.nav));
    setEditCurrentValueInput(String(f.currentValue));
    setEditInvested(String(f.investedAmount));
    setEditPurchaseDate(f.purchaseDate || todayIso);
    const matchedRef = matchMufapReferenceForAccount(f, mufapNavs);
    setEditMufapFundCode(f.mufapFundCode || matchedRef?.fundCode || '');
    setEditManualNavLocked(Boolean(f.manualNavLocked ?? isTakafulOrFlexiPlanName(f.fundName)));
    setTimeout(() => {
      editPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }

  function handleEditCategoryChoiceChange(nextChoice: FundCategoryChoice) {
    setEditCategoryChoice(nextChoice);
    if (nextChoice === 'LOW_RISK' || nextChoice === 'TAKAFUL_FLEXI') {
      setEditProvider('PQFT');
      setEditAccountType('MUTUAL_FUND');
      setEditRiskProfile('LOW_RISK_SHARIAH');
    } else if (nextChoice === 'MEDIUM_RISK') {
      setEditProvider('OTHER');
      setEditAccountType('MUTUAL_FUND');
      setEditRiskProfile('BALANCED_SHARIAH');
    } else if (nextChoice === 'HIGH_RISK') {
      setEditProvider('OTHER');
      setEditAccountType('MUTUAL_FUND');
      setEditRiskProfile('EQUITY_SHARIAH');
    } else if (nextChoice === 'RETIREMENT_VPS') {
      setEditProvider('MAHAANA');
      setEditAccountType('RETIREMENT_VPS');
      setEditRiskProfile('LOW_RISK_SHARIAH');
    } else {
      setEditProvider('OTHER');
      setEditAccountType('MUTUAL_FUND');
    }
  }

  async function handleSaveFundEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingFund) return;
    setEditErrorMsg(null);

    const parsedUnits = Number(editUnits);
    const parsedCurVal = Number(editCurrentValueInput);
    let parsedNav = Number(editNav);
    const parsedInvested = Number(editInvested);

    if (!editFundName.trim()) {
      setEditErrorMsg('Fund name is required.');
      return;
    }
    if (!Number.isFinite(parsedUnits) || parsedUnits <= 0) {
      setEditErrorMsg('Units must be greater than 0.');
      return;
    }
    if (
      Number.isFinite(parsedCurVal) &&
      parsedCurVal > 0 &&
      Math.abs(parsedCurVal - parsedUnits * parsedNav) > 1
    ) {
      parsedNav = Number((parsedCurVal / parsedUnits).toFixed(4));
    }
    if (!Number.isFinite(parsedNav) || parsedNav <= 0) {
      setEditErrorMsg('NAV must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedInvested) || parsedInvested < 0) {
      setEditErrorMsg('Invested cost cannot be negative.');
      return;
    }

    const updatedValue =
      Number.isFinite(parsedCurVal) && parsedCurVal > 0
        ? Number(parsedCurVal.toFixed(2))
        : Number((parsedUnits * parsedNav).toFixed(2));
    const matchedRef = matchMufapReferenceForAccount(
      {
        ...editingFund,
        provider: editProvider,
        fundName: editFundName.trim(),
        mufapFundCode: editMufapFundCode || undefined,
        manualNavLocked: editManualNavLocked,
      },
      mufapNavs,
    );
    const shouldSyncMufap = !editManualNavLocked && matchedRef !== undefined;
    const effectiveNav = shouldSyncMufap ? matchedRef.nav : parsedNav;
    const effectiveValue = shouldSyncMufap
      ? Number((parsedUnits * matchedRef.nav).toFixed(2))
      : updatedValue;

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
          nav: Number(effectiveNav.toFixed(4)),
          investedAmount: Number(parsedInvested.toFixed(2)),
          currentValue: effectiveValue,
          purchaseDate: editPurchaseDate || editingFund.purchaseDate || todayIso,
          lastUpdatedSource: shouldSyncMufap ? 'MUFAP_SYNC' : 'MANUAL',
          mufapFundCode: editMufapFundCode || matchedRef?.fundCode || undefined,
          manualNavLocked: editManualNavLocked,
        },
        !shouldSyncMufap,
      );
      setEditingFundId(null);
    } catch (err) {
      setEditErrorMsg(err instanceof Error ? err.message : 'Unable to save fund changes.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleRestoreTakafulInvestedValue(f: FundAccount) {
    const restoredVal = Number(Math.max(f.investedAmount, f.currentValue).toFixed(2));
    const restoredNav =
      f.units > 0 ? Number((restoredVal / f.units).toFixed(4)) : f.nav;
    await onUpdateFund(
      {
        ...f,
        nav: restoredNav,
        currentValue: restoredVal,
        lastUpdatedSource: 'MANUAL',
      },
      true,
    );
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

  const totalMetrics = useMemo(() => computeAggregateFundsReturnMetrics(funds), [funds]);
  const totalCurrent = totalMetrics.totalCurrent;
  const totalInvested = totalMetrics.totalInvested;
  const totalReturn = totalMetrics.profitLoss;

  const mutualOnlyFunds = useMemo(
    () => funds.filter((f) => f.accountType !== 'RETIREMENT_VPS'),
    [funds],
  );
  const mutualMetrics = useMemo(
    () => computeAggregateFundsReturnMetrics(mutualOnlyFunds),
    [mutualOnlyFunds],
  );

  const vpsFunds = useMemo(
    () => funds.filter((f) => f.accountType === 'RETIREMENT_VPS' || f.provider === 'MAHAANA'),
    [funds],
  );
  const vpsMetrics = useMemo(() => computeAggregateFundsReturnMetrics(vpsFunds), [vpsFunds]);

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

  const shariahCount = useMemo(
    () => mufapNavs.filter((m) => m.isShariah !== false).length,
    [mufapNavs],
  );
  const conventionalCount = mufapNavs.length - shariahCount;

  const scopedMufapList = useMemo(() => {
    const q = mufapSearch.trim().toLowerCase();
    return mufapNavs.filter((m) => {
      if (mufapScope === 'SHARIAH' && m.isShariah === false) return false;
      if (mufapScope === 'CONVENTIONAL' && m.isShariah !== false) return false;

      if (mufapCategoryFilter !== 'ALL') {
        const cat = m.category.toLowerCase();
        const nm = m.fundName.toLowerCase();
        const isVps = cat.includes('vps') || nm.includes('pension') || nm.includes('retirement');
        const isEq = cat.includes('equity') || cat.includes('etf') || cat.includes('index');
        const isMmInc =
          !isVps &&
          (cat.includes('money market') ||
            cat.includes('income') ||
            cat.includes('debt') ||
            cat.includes('fixed rate'));
        if (mufapCategoryFilter === 'VPS' && !isVps) return false;
        if (mufapCategoryFilter === 'EQUITY_ETF' && !isEq) return false;
        if (mufapCategoryFilter === 'MM_INCOME' && !isMmInc) return false;
        if (mufapCategoryFilter === 'ALLOC_OTHER' && (isVps || isEq || isMmInc)) return false;
      }

      if (!q) return true;
      return (
        m.fundName.toLowerCase().includes(q) ||
        m.fundCode.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.amcName ?? '').toLowerCase().includes(q)
      );
    });
  }, [mufapNavs, mufapSearch, mufapScope, mufapCategoryFilter]);

  const filteredMufapRows = useMemo(() => {
    if (showAllMufap || mufapSearch.trim()) return scopedMufapList;
    return scopedMufapList.slice(0, 50);
  }, [scopedMufapList, showAllMufap, mufapSearch]);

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
            Gain: {totalReturn >= 0 ? '+' : ''}
            {formatPkr(totalReturn)} ({totalMetrics.consolidatedReturnPct >= 0 ? '+' : ''}
            {totalMetrics.consolidatedReturnPct.toFixed(2)}% total ·{' '}
            {totalMetrics.annualizedReturnPct >= 0 ? '+' : ''}
            {totalMetrics.annualizedReturnPct.toFixed(2)}%/yr)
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
              Mutual Funds (Low / Med / High Risk)
            </span>
            {mutualOnlyFunds.length > 0 && (
              <button
                type="button"
                onClick={() => startEditFund(mutualOnlyFunds[0])}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline shrink-0"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(mutualMetrics.totalCurrent)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              mutualMetrics.profitLoss >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {mutualOnlyFunds.length > 0
              ? `Gain: ${mutualMetrics.profitLoss >= 0 ? '+' : ''}${formatPkr(mutualMetrics.profitLoss)} (${mutualMetrics.consolidatedReturnPct >= 0 ? '+' : ''}${mutualMetrics.consolidatedReturnPct.toFixed(2)}% total · ${mutualMetrics.annualizedReturnPct >= 0 ? '+' : ''}${mutualMetrics.annualizedReturnPct.toFixed(2)}%/yr)`
              : 'Low, Medium & High-Risk Shariah Mutual Funds'}
          </div>
          <div className="text-xs text-slate-500">
            {mutualOnlyFunds.length > 0
              ? `${mutualOnlyFunds.length} mutual account${mutualOnlyFunds.length === 1 ? '' : 's'} · Invested ${formatPkr(mutualMetrics.totalInvested)}`
              : 'MUFAP & Takaful Mutual Plans'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Islamic Retirement Plan (VPS)
            </span>
            {vpsFunds.length > 0 && (
              <button
                type="button"
                onClick={() => startEditFund(vpsFunds[0])}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline shrink-0"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(vpsMetrics.totalCurrent)}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              vpsMetrics.profitLoss >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {vpsFunds.length > 0
              ? `VPS Gain: ${vpsMetrics.profitLoss >= 0 ? '+' : ''}${formatPkr(vpsMetrics.profitLoss)} (${vpsMetrics.consolidatedReturnPct >= 0 ? '+' : ''}${vpsMetrics.consolidatedReturnPct.toFixed(2)}% total · ${vpsMetrics.annualizedReturnPct >= 0 ? '+' : ''}${vpsMetrics.annualizedReturnPct.toFixed(2)}%/yr)`
              : 'No retirement VPS funds yet'}
          </div>
          <div className="text-xs text-slate-500">
            {vpsFunds.length > 0
              ? `${vpsFunds.length} retirement VPS account${vpsFunds.length === 1 ? '' : 's'} · Invested ${formatPkr(vpsMetrics.totalInvested)}`
              : 'Islamic Voluntary Pension Sub-Funds'}
          </div>
        </div>
      </section>

      {/* Add Fund / Upload Snap */}
      <section ref={addFormRef} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Add Mutual Fund, Takaful Plan or Retirement Account
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect all {mufapNavs.length} MUFAP mutual funds &amp; VPS plans (live NAV sync) or track Family Takaful / Flexi plans with manual unit values
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Quick-fill MUFAP Mutual or Pension Fund"
              data-testid="mufap-preset-select"
              value={selectedPresetCode}
              onChange={(e) => applyMufapPreset(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg max-w-[290px]"
            >
              <option value="">Quick-fill All MUFAP Funds ({mufapNavs.length})...</option>
              {mufapNavs.map((m) => (
                <option key={m.fundCode} value={m.fundCode}>
                  {m.fundName} ({m.fundCode}) — NAV {m.nav.toFixed(4)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => directoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              Browse All {mufapNavs.length} Funds
            </button>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Fund / VPS Snap</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="fund-provider" className="block text-xs font-medium text-slate-700 mb-1">
              Category &amp; Risk Tier
            </label>
            <select
              id="fund-provider"
              data-testid="fund-category-select"
              value={categoryChoice}
              onChange={(e) => handleCategoryChoiceChange(e.target.value as FundCategoryChoice)}
              className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="LOW_RISK">Low-Risk Shariah Mutual Fund</option>
              <option value="MEDIUM_RISK">Medium-Risk Shariah Balanced Fund</option>
              <option value="HIGH_RISK">High-Risk Shariah Equity Fund</option>
              <option value="RETIREMENT_VPS">Islamic Retirement Plan (VPS)</option>
              <option value="TAKAFUL_FLEXI">Takaful / Flexi Plan (Manual NAV)</option>
              <option value="OTHER">Other Shariah / Pension Fund</option>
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
              ref={unitsInputRef}
              id="fund-units"
              type="number"
              step="any"
              min="0.0001"
              placeholder="e.g. 448.45"
              value={units}
              onChange={(e) => handleUnitsInputChange(e.target.value)}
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
              onChange={(e) => handleNavInputChange(e.target.value)}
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
              placeholder="e.g. 400000"
              value={investedAmount}
              onChange={(e) => setInvestedAmount(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-7 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex items-center gap-1.5">
                <span>Current Value (PKR):</span>
                <input
                  id="fund-current-value"
                  data-testid="fund-current-value-input"
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Auto from NAV or enter value"
                  value={currentValueInput}
                  onChange={(e) => handleCurrentValueInputChange(e.target.value)}
                  className="w-36 px-2 py-1 font-mono bg-slate-50 border border-slate-200 rounded"
                />
              </label>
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
                  <option value="MUTUAL_FUND">Mutual Fund / Takaful</option>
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
                  <option value="BALANCED_SHARIAH">Medium-Risk Balanced</option>
                  <option value="EQUITY_SHARIAH">High-Risk Equity</option>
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
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end"
            >
              <div className="lg:col-span-2">
                <label htmlFor="edit-fund-provider" className="block text-xs font-medium text-slate-700 mb-1">
                  Category &amp; Risk Tier
                </label>
                <select
                  id="edit-fund-provider"
                  value={editCategoryChoice}
                  onChange={(e) =>
                    handleEditCategoryChoiceChange(e.target.value as FundCategoryChoice)
                  }
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="LOW_RISK">Low-Risk Shariah Mutual Fund</option>
                  <option value="MEDIUM_RISK">Medium-Risk Shariah Balanced Fund</option>
                  <option value="HIGH_RISK">High-Risk Shariah Equity Fund</option>
                  <option value="RETIREMENT_VPS">Islamic Retirement Plan (VPS)</option>
                  <option value="TAKAFUL_FLEXI">Takaful / Flexi Plan (Manual NAV)</option>
                  <option value="OTHER">Other Shariah / Pension Fund</option>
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
                  onChange={(e) => {
                    setEditUnits(e.target.value);
                    const u = Number(e.target.value);
                    const n = Number(editNav);
                    if (Number.isFinite(u) && u > 0 && Number.isFinite(n) && n > 0) {
                      setEditCurrentValueInput((u * n).toFixed(2));
                    }
                  }}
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
                  onChange={(e) => {
                    setEditNav(e.target.value);
                    const n = Number(e.target.value);
                    const u = Number(editUnits);
                    if (Number.isFinite(n) && n > 0 && Number.isFinite(u) && u > 0) {
                      setEditCurrentValueInput((u * n).toFixed(2));
                    }
                  }}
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

              <div className="sm:col-span-2 lg:col-span-7 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <span>Current Value (PKR):</span>
                    <input
                      id="edit-fund-current-value"
                      type="number"
                      step="any"
                      min="0"
                      value={editCurrentValueInput}
                      onChange={(e) => {
                        setEditCurrentValueInput(e.target.value);
                        const v = Number(e.target.value);
                        const u = Number(editUnits);
                        if (Number.isFinite(v) && v > 0 && Number.isFinite(u) && u > 0) {
                          setEditNav((v / u).toFixed(4));
                        }
                      }}
                      className="w-32 px-2 py-1 font-mono bg-white border border-slate-300 rounded"
                    />
                  </label>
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
                      <option value="MUTUAL_FUND">Mutual Fund / Takaful</option>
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
                      <option value="BALANCED_SHARIAH">Medium-Risk Balanced</option>
                      <option value="EQUITY_SHARIAH">High-Risk Equity</option>
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Link MUFAP Fund:</span>
                    <select
                      aria-label="Edit Linked MUFAP Fund"
                      data-testid="edit-fund-mufap-link"
                      value={editMufapFundCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setEditMufapFundCode(code);
                        const found = mufapNavs.find((m) => m.fundCode === code);
                        if (found) {
                          setEditManualNavLocked(false);
                          setEditNav(String(found.nav));
                          const u = Number(editUnits);
                          if (Number.isFinite(u) && u > 0) {
                            setEditCurrentValueInput((u * found.nav).toFixed(2));
                          }
                        }
                      }}
                      className="px-2 py-1 bg-white border border-slate-300 rounded max-w-[200px]"
                    >
                      <option value="">Auto-Match by Name</option>
                      {mufapNavs.map((m) => (
                        <option key={m.fundCode} value={m.fundCode}>
                          {m.fundCode} · {m.fundName} ({m.nav.toFixed(2)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="edit-fund-manual-lock"
                      checked={editManualNavLocked}
                      onChange={(e) => setEditManualNavLocked(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    <span>Manual NAV Lock (Custom Plan)</span>
                  </label>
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
                <th className="py-3 px-4 text-right">Profit / Loss (Total &amp; Annualized)</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {funds.map((f) => {
                const retMetrics = computeFundReturnMetrics(
                  f.investedAmount,
                  f.currentValue,
                  f.purchaseDate,
                );
                const gain = retMetrics.profitLoss;
                const isEditingRow = editingFundId === f.id;
                const proj = fundProjectionsById.get(f.id);
                const isExpanded = expandedTaxProjIds.has(f.id);
                const isTakaful = isTakafulOrFlexiPlanName(f.fundName);
                const matchedRef = matchMufapReferenceForAccount(f, mufapNavs);
                const isSyncedMufap =
                  !f.manualNavLocked && !isTakaful && (f.lastUpdatedSource === 'MUFAP_SYNC' || matchedRef !== undefined);
                const hasTakafulMismatch =
                  isTakaful &&
                  f.investedAmount > 0 &&
                  (Math.abs(f.nav - 123.5706) < 0.05 ||
                    f.currentValue < f.investedAmount * 0.65);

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
                            {isTakaful
                              ? 'Takaful / Flexi'
                              : f.accountType === 'RETIREMENT_VPS'
                                ? 'Retirement VPS'
                                : 'Mutual Fund'}
                          </span>
                          <span>·</span>
                          <span>{RISK_LABELS[f.riskProfile]}</span>
                          <span>·</span>
                          <span
                            className={
                              isSyncedMufap
                                ? 'text-emerald-700 font-medium'
                                : isTakaful || f.manualNavLocked
                                  ? 'text-sky-700 font-medium'
                                  : 'text-slate-500'
                            }
                          >
                            {isSyncedMufap
                              ? `MUFAP Live${matchedRef ? ` · ${matchedRef.fundCode}` : ''}`
                              : isTakaful || f.manualNavLocked
                                ? 'Manual Plan NAV'
                                : f.lastUpdatedSource}
                          </span>
                        </div>
                        {hasTakafulMismatch && (
                          <div className="mt-1.5 inline-flex flex-wrap items-center gap-2 px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-md text-[11px] text-amber-900">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                            <span>MUFAP unit NAV was applied to a Takaful/Flexi plan.</span>
                            <button
                              type="button"
                              data-testid={`restore-takaful-${f.id}`}
                              onClick={() => handleRestoreTakafulInvestedValue(f)}
                              className="font-semibold text-emerald-900 underline hover:no-underline"
                            >
                              Restore Invested Cost ({formatPkr(f.investedAmount)})
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{proj?.purchaseDate || f.purchaseDate || '2026-01-01'}</div>
                        <div className="text-[11px] text-slate-500">
                          {retMetrics.daysHeld} days held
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
                        <div>
                          {gain >= 0 ? '+' : ''}
                          {formatPkr(gain)}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          <span className={gain >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                            {retMetrics.consolidatedReturnPct >= 0 ? '+' : ''}
                            {retMetrics.consolidatedReturnPct.toFixed(1)}% Total
                          </span>
                          {' · '}
                          <span>
                            {retMetrics.annualizedReturnPct >= 0 ? '+' : ''}
                            {retMetrics.annualizedReturnPct.toFixed(1)}%/yr
                          </span>
                        </div>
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

      {/* Official MUFAP Daily NAV, FMR Reports & PSX Portals Strip */}
      <section
        data-testid="mufap-fmr-portals"
        aria-label="MUFAP and AMC Fund Manager Reports"
        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4"
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Official MUFAP Live NAVs &amp; Monthly Fund Manager Reports (FMR)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify daily unit NAVs, expense ratios, and Shariah AMC Fund Manager Reports directly on official portals
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            {
              label: 'MUFAP Daily NAVs',
              href: 'https://www.mufap.com.pk/nav-returns-performance.php',
            },
            {
              label: 'MUFAP FMR & Industry Stats',
              href: 'https://www.mufap.com.pk/industry-statistics.php',
            },
            {
              label: 'PQAMCL Prices & FMR',
              href: 'https://www.pqamcl.com/',
            },
            {
              label: 'Mahaana FMR',
              href: 'https://www.mahaana.com/',
            },
            {
              label: 'Al Meezan FMR',
              href: 'https://www.almeezangroup.com/fund-manager-reports/',
            },
            {
              label: 'NBP Funds FMR',
              href: 'https://www.nbpfunds.com/downloads/fund-manager-report/',
            },
          ].map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          ))}
        </div>
      </section>

      {/* Complete Live MUFAP Directory (All AMCs, Shariah & Conventional, Mutual & VPS Pension Funds) */}
      <section
        ref={directoryRef}
        data-testid="mufap-live-directory"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                All Live MUFAP Mutual &amp; Pension Funds Directory ({mufapNavs.length} Funds)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {mufapSource === 'LIVE_MUFAP'
                  ? `Real-Time MUFAP Sync (${latestMufapDate}${lastSyncedAt ? ` · synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''})`
                  : 'Cached MUFAP Reference Snapshot'}{' '}
                · Click <strong>+ Select</strong> to add any fund to your portfolio
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                data-testid="mufap-directory-search"
                aria-label="Search live MUFAP funds"
                placeholder="Search any MUFAP fund, AMC, or ticker..."
                value={mufapSearch}
                onChange={(e) => setMufapSearch(e.target.value)}
                className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg w-64 focus:outline-none focus:ring-2 focus:ring-emerald-700"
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

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by Shariah compliance">
              <button
                type="button"
                data-testid="mufap-scope-all"
                onClick={() => setMufapScope('ALL')}
                className={`px-3 py-1.5 font-medium rounded-lg border transition-colors ${
                  mufapScope === 'ALL'
                    ? 'bg-emerald-800 text-white border-emerald-800'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                All MUFAP ({mufapNavs.length})
              </button>
              <button
                type="button"
                data-testid="mufap-scope-shariah"
                onClick={() => setMufapScope('SHARIAH')}
                className={`px-3 py-1.5 font-medium rounded-lg border transition-colors ${
                  mufapScope === 'SHARIAH'
                    ? 'bg-emerald-800 text-white border-emerald-800'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Shariah Compliant ({shariahCount})
              </button>
              {conventionalCount > 0 && (
                <button
                  type="button"
                  data-testid="mufap-scope-conventional"
                  onClick={() => setMufapScope('CONVENTIONAL')}
                  className={`px-3 py-1.5 font-medium rounded-lg border transition-colors ${
                    mufapScope === 'CONVENTIONAL'
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Conventional ({conventionalCount})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by fund category">
              {(
                [
                  ['ALL', 'All Categories'],
                  ['MM_INCOME', 'Money Market & Income'],
                  ['EQUITY_ETF', 'Equity & ETFs'],
                  ['VPS', 'Pension / VPS'],
                  ['ALLOC_OTHER', 'Allocation & FoF'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMufapCategoryFilter(key)}
                  className={`px-2.5 py-1 font-medium rounded-md border transition-colors ${
                    mufapCategoryFilter === key
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 shadow-xs">
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Fund Name &amp; AMC</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">NAV (PKR)</th>
                <th className="py-3 px-4 text-right">1Y / YTD Return</th>
                <th className="py-3 px-4 text-right">AUM / TER</th>
                <th className="py-3 px-4 text-right">NAV Date</th>
                <th className="py-3 px-4 text-right">Track</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMufapRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    No MUFAP funds matched your current search or filter.
                  </td>
                </tr>
              ) : (
                filteredMufapRows.map((m) => {
                  const isSelected = selectedFund?.fundCode === m.fundCode;
                  const retPct = m.oneYearReturnPct ?? m.ytdReturnPct;
                  return (
                    <tr
                      key={m.fundCode}
                      onClick={() => setSelectedFundCode(m.fundCode)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{m.fundName}</div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono font-semibold text-slate-600">{m.fundCode}</span>
                          {m.amcName && (
                            <>
                              <span>·</span>
                              <span>{m.amcName}</span>
                            </>
                          )}
                          <span>·</span>
                          <span
                            className={
                              m.isShariah !== false
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-600'
                            }
                          >
                            {m.isShariah !== false ? 'Shariah Compliant' : 'Conventional'}
                          </span>
                        </div>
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
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {m.aumBln ? `${m.aumBln.toFixed(1)}B` : '—'}
                        {m.expenseRatioPct !== undefined ? ` · ${m.expenseRatioPct.toFixed(2)}%` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {m.validityDate}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          data-testid={`select-mufap-${m.fundCode}`}
                          onClick={() => applyMufapPreset(m.fundCode, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          <span>Select</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Showing {filteredMufapRows.length} of {scopedMufapList.length} matching live MUFAP funds ({mufapNavs.length} total)
          </span>
          {!mufapSearch.trim() && scopedMufapList.length > 50 && (
            <button
              type="button"
              data-testid="toggle-show-all-mufap"
              onClick={() => setShowAllMufap((prev) => !prev)}
              className="font-medium text-emerald-800 hover:underline"
            >
              {showAllMufap ? 'Show Top 50' : `Show All ${scopedMufapList.length} Matching Funds`}
            </button>
          )}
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
                className="h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg w-full sm:w-auto sm:max-w-[290px]"
              >
                {mufapNavs.map((m) => (
                  <option key={m.fundCode} value={m.fundCode}>
                    {m.fundName} ({m.fundCode})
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

            {selectedFundSlices.length > 0 ? (
              <DonutAllocationChart
                title={`${selectedFund.fundCode} Asset Class Mix`}
                subtitle={selectedFund.category}
                centerLabel="Allocation"
                centerValue="100%"
                slices={selectedFundSlices}
              />
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {selectedFund.fundName} ({selectedFund.fundCode})
                  </span>
                  <button
                    type="button"
                    onClick={() => applyMufapPreset(selectedFund.fundCode, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Track This Fund</span>
                  </button>
                </div>
                <p className="text-slate-600">
                  {selectedFund.amcName ? `${selectedFund.amcName} · ` : ''}
                  {selectedFund.category} ·{' '}
                  {selectedFund.isShariah !== false ? 'Shariah Compliant' : 'Conventional'}
                  {selectedFund.riskProfileLabel ? ` · Risk: ${selectedFund.riskProfileLabel}` : ''}
                </p>
              </div>
            )}

            {/* Top Underlying Holdings (%) */}
            {(selectedFund.topHoldings ?? []).length > 0 && (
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
            )}
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5 min-w-0">
            <div className="space-y-4">
              {combinedAssetSlices.length > 0 ? (
                <DonutAllocationChart
                  title="Your Funds Underlying Asset Mix"
                  subtitle="Combined Mutual & Retirement fund look-through exposure"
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
    </div>
  );
}
