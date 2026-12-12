import { useMemo, useState, type FormEvent } from 'react';
import { PieChart, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import type {
  FundAccount,
  FundAccountType,
  FundProvider,
  FundRiskProfile,
  Kmi30Stock,
  MufapFundNav,
  PsxHolding,
} from '../types/portfolio';
import { computeMutualFundLookThrough, formatPkr } from '../utils/portfolioMath';
import { CHART_HEX_PALETTE, DonutAllocationChart } from './PortfolioCharts';

interface FundsRetirementViewProps {
  funds: FundAccount[];
  mufapNavs: MufapFundNav[];
  mufapSource: 'LIVE_MUFAP' | 'REFERENCE_SNAPSHOT';
  syncing: boolean;
  holdings?: PsxHolding[];
  universeMap?: Record<string, Kmi30Stock>;
  onSyncMufap: () => Promise<void>;
  onAddFund: (fund: Omit<FundAccount, 'id' | 'ownerId'>) => Promise<void>;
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
  syncing,
  holdings = [],
  universeMap = {},
  onSyncMufap,
  onAddFund,
  onDeleteFund,
  onOpenSnapModal,
}: FundsRetirementViewProps) {
  const [provider, setProvider] = useState<FundProvider>('PQFT');
  const [fundName, setFundName] = useState('PQFT Pak-Qatar Islamic Income Fund (Low-Risk Shariah)');
  const [accountType, setAccountType] = useState<FundAccountType>('MUTUAL_FUND');
  const [riskProfile, setRiskProfile] = useState<FundRiskProfile>('LOW_RISK_SHARIAH');
  const [units, setUnits] = useState('');
  const [nav, setNav] = useState('106.42');
  const [investedAmount, setInvestedAmount] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedFundCode, setSelectedFundCode] = useState<string>(
    mufapNavs[0]?.fundCode ?? 'PQIIF',
  );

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

  const totalCurrent = funds.reduce((s, f) => s + f.currentValue, 0);
  const totalInvested = funds.reduce((s, f) => s + f.investedAmount, 0);
  const totalReturn = totalCurrent - totalInvested;
  const totalReturnPct = totalInvested > 0 ? (totalReturn / totalInvested) * 100 : 0;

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

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Total Mutual Funds & Retirement
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(totalCurrent)}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Invested: {formatPkr(totalInvested)} · Auto-revalued via MUFAP
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            PQFT Low-Risk Shariah Balance
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(
              funds
                .filter((f) => f.provider === 'PQFT')
                .reduce((s, f) => s + f.currentValue, 0),
            )}
          </div>
          <div className="text-xs text-slate-600">Pak-Qatar Islamic Mutual Funds</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Mahaana Retirement Plan (VPS)
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatPkr(
              funds
                .filter((f) => f.provider === 'MAHAANA')
                .reduce((s, f) => s + f.currentValue, 0),
            )}
          </div>
          <div
            className={`text-xs font-medium font-mono tabular-nums ${
              totalReturn >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            Combined Gain: {totalReturn >= 0 ? '+' : ''}
            {formatPkr(totalReturn)} ({totalReturnPct >= 0 ? '+' : ''}
            {totalReturnPct.toFixed(2)}%)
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
              <option value="">Quick-fill Known MUFAP / VPS Fund...</option>
              {mufapNavs.map((m) => (
                <option key={m.fundCode} value={m.fundCode}>
                  {m.fundCode} — {m.fundName} (NAV {m.nav.toFixed(2)})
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
              step="0.01"
              min="0.01"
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
              step="0.01"
              min="0.01"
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
              step="1"
              min="0"
              placeholder="Optional"
              value={investedAmount}
              onChange={(e) => setInvestedAmount(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-6 flex items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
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

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Provider & Fund</th>
                <th className="py-3 px-4">Type & Risk</th>
                <th className="py-3 px-4 text-right">Units</th>
                <th className="py-3 px-4 text-right">NAV</th>
                <th className="py-3 px-4 text-right">Invested</th>
                <th className="py-3 px-4 text-right">Current Value</th>
                <th className="py-3 px-4 text-right">Gain / Return</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {funds.map((f) => {
                const gain = f.currentValue - f.investedAmount;
                const pct = f.investedAmount > 0 ? (gain / f.investedAmount) * 100 : 0;
                return (
                  <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{f.fundName}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <span>{PROVIDER_LABELS[f.provider]}</span>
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
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {f.accountType === 'RETIREMENT_VPS' ? 'Retirement VPS' : 'Mutual Fund'} ·{' '}
                      {RISK_LABELS[f.riskProfile]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {f.units.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {f.nav.toFixed(2)}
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
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete ${f.fundName}`}
                        onClick={() => onDeleteFund(f.id)}
                        className="p-2 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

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
                {mufapNavs.map((m) => (
                  <option key={m.fundCode} value={m.fundCode}>
                    {m.fundCode} — {m.fundName}
                  </option>
                ))}
              </select>
            </div>

            {/* Fund Meta Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono tabular-nums">
              <div>
                <div className="text-slate-500 font-sans">NAV / Unit</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  PKR {selectedFund.nav.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">YTD Return</div>
                <div className="font-semibold text-emerald-800 mt-0.5">
                  +{selectedFund.ytdReturnPct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">Fund Size (AUM)</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  PKR {(selectedFund.aumBln ?? 0).toFixed(1)}B
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">Expense Ratio</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {(selectedFund.expenseRatioPct ?? 0).toFixed(2)}%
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
              MUFAP Shariah Mutual Fund & VPS NAV Reference
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Source:{' '}
              {mufapSource === 'LIVE_MUFAP'
                ? 'Live MUFAP Feed (mufap.com.pk)'
                : 'Cached MUFAP Reference Snapshot'}{' '}
              · Click any fund row to inspect its holdings %
            </p>
          </div>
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

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Fund</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">NAV (PKR)</th>
                <th className="py-3 px-4 text-right">YTD Return</th>
                <th className="py-3 px-4 text-right">Top Holding</th>
                <th className="py-3 px-4 text-right">Validity Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mufapNavs.map((m) => {
                const isSelected = selectedFund?.fundCode === m.fundCode;
                const leadHolding = m.topHoldings?.[0];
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
                      {m.nav.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      +{m.ytdReturnPct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      {leadHolding ? `${leadHolding.symbol ?? leadHolding.sector} (${leadHolding.pct.toFixed(0)}%)` : '—'}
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
      </section>
    </div>
  );
}
