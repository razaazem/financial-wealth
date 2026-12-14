import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  Check,
  Flame,
  HandCoins,
  PiggyBank,
  Plus,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  FundAccount,
  Kmi30Stock,
  LoanDirection,
  LoanRecord,
  PersonalAsset,
  PortfolioAccount,
  PsxHolding,
  WealthSettings,
} from '../types/portfolio';
import {
  computeFireProjection,
  computeFullNetWorthSummary,
  computeRetirementProjection,
  computeSalaryExpenseBudget,
  computeSalaryInvestmentPlan,
  formatPkr,
} from '../utils/portfolioMath';
import { createRecordId } from '../services/portfolioStore';

export type WealthViewMode = 'ALL' | 'NET_WORTH_LOANS' | 'CALCULATORS';
export type CalculatorTab = 'FIRE' | 'RETIREMENT' | 'INVEST_SALARY' | 'EXPENSE_SALARY';

interface WealthCalculatorsViewProps {
  mode?: WealthViewMode;
  initialCalcTab?: CalculatorTab;
  ownerId: string;
  allPortfolios: PortfolioAccount[];
  allHoldings: PsxHolding[];
  allFunds: FundAccount[];
  personalAssets?: PersonalAsset[];
  goldTola24kPkr?: number;
  silverTolaPkr?: number;
  universeMap: Record<string, Kmi30Stock>;
  loans: LoanRecord[];
  wealthSettings: WealthSettings;
  onUpsertLoan: (loan: LoanRecord, isNew: boolean) => Promise<void>;
  onDeleteLoan: (loanId: string) => Promise<void>;
  onSaveWealthSettings: (settings: WealthSettings) => Promise<void>;
}

export function WealthCalculatorsView({
  mode = 'ALL',
  initialCalcTab = 'FIRE',
  ownerId,
  allPortfolios,
  allHoldings,
  allFunds,
  personalAssets = [],
  goldTola24kPkr,
  silverTolaPkr,
  universeMap,
  loans,
  wealthSettings,
  onUpsertLoan,
  onDeleteLoan,
  onSaveWealthSettings,
}: WealthCalculatorsViewProps) {
  const todayIso = new Date().toISOString().slice(0, 10);

  // Local editable Wealth Settings
  const [emergencyManualInput, setEmergencyManualInput] = useState(
    String(wealthSettings.emergencyFundManual),
  );
  const [emergencyMonthsInput, setEmergencyMonthsInput] = useState(
    String(wealthSettings.emergencyTargetMonths),
  );
  const [retirementManualInput, setRetirementManualInput] = useState(
    String(wealthSettings.retirementFundManual),
  );
  const [salaryInput, setSalaryInput] = useState(String(wealthSettings.monthlySalary));
  const [expensesInput, setExpensesInput] = useState(String(wealthSettings.monthlyExpenses));
  const [extraInvestInput, setExtraInvestInput] = useState(
    String(wealthSettings.extraMonthlyInvestment),
  );
  const [currentAgeInput, setCurrentAgeInput] = useState(String(wealthSettings.currentAge));
  const [retirementAgeInput, setRetirementAgeInput] = useState(
    String(wealthSettings.retirementAge),
  );
  const [expectedReturnInput, setExpectedReturnInput] = useState(
    String(wealthSettings.expectedAnnualReturnPct),
  );
  const [inflationInput, setInflationInput] = useState(String(wealthSettings.inflationPct));
  const [swrInput, setSwrInput] = useState(String(wealthSettings.safeWithdrawalPct));
  const [savingSettings, setSavingSettings] = useState(false);

  // Sync if props load from Firestore
  useEffect(() => {
    setEmergencyManualInput(String(wealthSettings.emergencyFundManual));
    setEmergencyMonthsInput(String(wealthSettings.emergencyTargetMonths));
    setRetirementManualInput(String(wealthSettings.retirementFundManual));
    setSalaryInput(String(wealthSettings.monthlySalary));
    setExpensesInput(String(wealthSettings.monthlyExpenses));
    setExtraInvestInput(String(wealthSettings.extraMonthlyInvestment));
    setCurrentAgeInput(String(wealthSettings.currentAge));
    setRetirementAgeInput(String(wealthSettings.retirementAge));
    setExpectedReturnInput(String(wealthSettings.expectedAnnualReturnPct));
    setInflationInput(String(wealthSettings.inflationPct));
    setSwrInput(String(wealthSettings.safeWithdrawalPct));
  }, [wealthSettings]);

  // Loan CRUD Form State
  const [loanFilter, setLoanFilter] = useState<'ALL' | 'GIVEN' | 'BORROWED'>('ALL');
  const [loanDirection, setLoanDirection] = useState<LoanDirection>('GIVEN');
  const [counterparty, setCounterparty] = useState('');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [loanDate, setLoanDate] = useState(todayIso);
  const [dueDate, setDueDate] = useState('');
  const [profitRatePct, setProfitRatePct] = useState('0');
  const [loanNote, setLoanNote] = useState('');
  const [loanError, setLoanError] = useState<string | null>(null);
  const [savingLoan, setSavingLoan] = useState(false);
  const [repayAmountMap, setRepayAmountMap] = useState<Record<string, string>>({});

  // Calculator Tabs & Custom Sliders
  const [calcTab, setCalcTab] = useState<CalculatorTab>(initialCalcTab);
  useEffect(() => {
    setCalcTab(initialCalcTab);
  }, [initialCalcTab]);
  const [essentialsPct, setEssentialsPct] = useState(50);
  const [emergencyPct, setEmergencyPct] = useState(10);
  const [psxEquitiesPct, setPsxEquitiesPct] = useState(20);
  const [retirementVpsPct, setRetirementVpsPct] = useState(12);
  const [sadaqahGoalsPct, setSadaqahGoalsPct] = useState(8);

  const liveDraftSettings: WealthSettings = useMemo(
    () => ({
      ...wealthSettings,
      ownerId,
      emergencyFundManual: Math.max(0, Number(emergencyManualInput) || 0),
      emergencyTargetMonths: Math.max(1, Math.min(36, Number(emergencyMonthsInput) || 6)),
      retirementFundManual: Math.max(0, Number(retirementManualInput) || 0),
      monthlySalary: Math.max(0, Number(salaryInput) || 0),
      monthlyExpenses: Math.max(0, Number(expensesInput) || 0),
      extraMonthlyInvestment: Math.max(0, Number(extraInvestInput) || 0),
      currentAge: Math.max(15, Math.min(85, Number(currentAgeInput) || 32)),
      retirementAge: Math.max(25, Math.min(95, Number(retirementAgeInput) || 60)),
      expectedAnnualReturnPct: Math.max(-10, Math.min(60, Number(expectedReturnInput) || 18)),
      inflationPct: Math.max(0, Math.min(40, Number(inflationInput) || 10)),
      safeWithdrawalPct: Math.max(2, Math.min(10, Number(swrInput) || 4)),
    }),
    [
      wealthSettings,
      ownerId,
      emergencyManualInput,
      emergencyMonthsInput,
      retirementManualInput,
      salaryInput,
      expensesInput,
      extraInvestInput,
      currentAgeInput,
      retirementAgeInput,
      expectedReturnInput,
      inflationInput,
      swrInput,
    ],
  );

  const netWorthSummary = useMemo(
    () =>
      computeFullNetWorthSummary({
        allHoldings,
        allFunds,
        allPortfolios,
        universeMap,
        loans,
        wealthSettings: liveDraftSettings,
        personalAssets,
        goldTola24kPkr,
        silverTolaPkr,
      }),
    [
      allHoldings,
      allFunds,
      allPortfolios,
      universeMap,
      loans,
      liveDraftSettings,
      personalAssets,
      goldTola24kPkr,
      silverTolaPkr,
    ],
  );

  const fireResult = useMemo(
    () =>
      computeFireProjection({
        currentCorpus: Math.max(0, netWorthSummary.netWorth),
        monthlyExpenses: Math.max(10000, liveDraftSettings.monthlyExpenses),
        monthlyContribution: liveDraftSettings.extraMonthlyInvestment,
        annualReturnPct: liveDraftSettings.expectedAnnualReturnPct,
        inflationPct: liveDraftSettings.inflationPct,
        safeWithdrawalPct: liveDraftSettings.safeWithdrawalPct,
        currentAge: liveDraftSettings.currentAge,
      }),
    [netWorthSummary.netWorth, liveDraftSettings],
  );

  const retirementResult = useMemo(
    () =>
      computeRetirementProjection({
        currentRetirementBalance: netWorthSummary.totalRetirementWealth,
        monthlyContribution: Math.max(
          5000,
          Math.round(liveDraftSettings.extraMonthlyInvestment * 0.45),
        ),
        currentAge: liveDraftSettings.currentAge,
        retirementAge: liveDraftSettings.retirementAge,
        annualReturnPct: liveDraftSettings.expectedAnnualReturnPct,
        inflationPct: liveDraftSettings.inflationPct,
        safeWithdrawalPct: liveDraftSettings.safeWithdrawalPct,
      }),
    [netWorthSummary.totalRetirementWealth, liveDraftSettings],
  );

  const salaryInvestPlan = useMemo(
    () =>
      computeSalaryInvestmentPlan({
        monthlySalary: liveDraftSettings.monthlySalary,
        essentialsPct,
        emergencyPct,
        psxEquitiesPct,
        retirementVpsPct,
        sadaqahOrGoalsPct: sadaqahGoalsPct,
        expectedAnnualReturnPct: liveDraftSettings.expectedAnnualReturnPct,
      }),
    [
      liveDraftSettings.monthlySalary,
      liveDraftSettings.expectedAnnualReturnPct,
      essentialsPct,
      emergencyPct,
      psxEquitiesPct,
      retirementVpsPct,
      sadaqahGoalsPct,
    ],
  );

  const expenseBudgetResult = useMemo(
    () =>
      computeSalaryExpenseBudget({
        monthlySalary: liveDraftSettings.monthlySalary,
        actualMonthlyExpenses: liveDraftSettings.monthlyExpenses,
        currentEmergencyReserve: netWorthSummary.totalEmergencyReserve,
        targetEmergencyMonths: liveDraftSettings.emergencyTargetMonths,
      }),
    [liveDraftSettings, netWorthSummary.totalEmergencyReserve],
  );

  async function handleSaveReserves(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await onSaveWealthSettings(liveDraftSettings);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddLoan(e: FormEvent) {
    e.preventDefault();
    setLoanError(null);
    const cleanParty = counterparty.trim();
    const parsedPrincipal = Number(principalAmount);
    if (!cleanParty) {
      setLoanError('Please enter the person or institution name.');
      return;
    }
    if (!Number.isFinite(parsedPrincipal) || parsedPrincipal <= 0) {
      setLoanError('Loan principal amount must be greater than 0.');
      return;
    }

    const newLoan: LoanRecord = {
      id: createRecordId('loan'),
      ownerId,
      direction: loanDirection,
      counterparty: cleanParty.slice(0, 120),
      principalAmount: Number(parsedPrincipal.toFixed(2)),
      remainingAmount: Number(parsedPrincipal.toFixed(2)),
      loanDate: loanDate || todayIso,
      dueDate: dueDate || '',
      profitRatePct: Math.max(0, Number(profitRatePct) || 0),
      status: 'ACTIVE',
      note: loanNote.trim().slice(0, 240),
    };

    setSavingLoan(true);
    try {
      await onUpsertLoan(newLoan, true);
      setCounterparty('');
      setPrincipalAmount('');
      setLoanNote('');
      setDueDate('');
    } catch (err) {
      setLoanError(err instanceof Error ? err.message : 'Unable to save loan record.');
    } finally {
      setSavingLoan(false);
    }
  }

  async function handleRecordLoanPayment(loan: LoanRecord) {
    const rawAmt = Number(repayAmountMap[loan.id]);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) return;
    const nextRemaining = Math.max(0, Number((loan.remainingAmount - rawAmt).toFixed(2)));
    await onUpsertLoan(
      {
        ...loan,
        remainingAmount: nextRemaining,
        status: nextRemaining <= 0.01 ? 'SETTLED' : 'ACTIVE',
      },
      false,
    );
    setRepayAmountMap((prev) => ({ ...prev, [loan.id]: '' }));
  }

  async function handleToggleSettleLoan(loan: LoanRecord) {
    const nextSettled = loan.status !== 'SETTLED';
    await onUpsertLoan(
      {
        ...loan,
        status: nextSettled ? 'SETTLED' : 'ACTIVE',
        remainingAmount: nextSettled ? 0 : loan.remainingAmount || loan.principalAmount,
      },
      false,
    );
  }

  const visibleLoans = useMemo(
    () =>
      loans.filter((l) => (loanFilter === 'ALL' ? true : l.direction === loanFilter)),
    [loans, loanFilter],
  );

  const netLoanPosition =
    netWorthSummary.loansGivenActive - netWorthSummary.loansBorrowedActive;

  const showNetWorthAndLoans = mode === 'ALL' || mode === 'NET_WORTH_LOANS';
  const showCalculators = mode === 'ALL' || mode === 'CALCULATORS';

  return (
    <div className="space-y-6">
      {showNetWorthAndLoans && (
        <>
          {/* Full Consolidated Net Worth Header */}
          <section
            data-testid="full-net-worth-ledger"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-emerald-800" aria-hidden="true" />
              <h1 className="text-lg font-bold text-slate-900">
                Full Personal Wealth, Loans &amp; Financial Planning Hub
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Consolidates all PSX Portfolios ({allPortfolios.length}), Mutual Funds, Emergency Fund Reserve, Retirement Funds, Free Cash, Loans Given (+), and Loans Borrowed (−)
            </p>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div className="text-[11px] uppercase tracking-wide font-semibold text-slate-500">
              Total Net Worth
            </div>
            <div
              data-testid="full-net-worth-value"
              className="text-2xl sm:text-3xl font-bold text-emerald-900"
            >
              {formatPkr(netWorthSummary.netWorth)}
            </div>
            <div className="text-xs text-slate-600">
              Gross Assets {formatPkr(netWorthSummary.grossAssets)} − Liabilities{' '}
              {formatPkr(netWorthSummary.totalLiabilities)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] font-medium text-slate-500">All PSX Equities</div>
            <div className="text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatPkr(netWorthSummary.psxTotalAllPortfolios)}
            </div>
            <div className="text-[11px] text-slate-500">{allPortfolios.length} portfolios</div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] font-medium text-slate-500">Mutual Funds</div>
            <div className="text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatPkr(netWorthSummary.mutualFundsNonRetirement)}
            </div>
            <div className="text-[11px] text-slate-500">Mutual Funds &amp; MUFAP Live</div>
          </div>

          <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-1">
            <div className="text-[11px] font-medium text-sky-900">Emergency Fund</div>
            <div
              data-testid="total-emergency-reserve"
              className="text-base font-bold text-sky-950 font-mono tabular-nums"
            >
              {formatPkr(netWorthSummary.totalEmergencyReserve)}
            </div>
            <div className="text-[11px] text-sky-800">
              {expenseBudgetResult.emergencyCoverageMonths} mo cover
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1">
            <div className="text-[11px] font-medium text-indigo-900">Retirement Fund</div>
            <div
              data-testid="total-retirement-wealth"
              className="text-base font-bold text-indigo-950 font-mono tabular-nums"
            >
              {formatPkr(netWorthSummary.totalRetirementWealth)}
            </div>
            <div className="text-[11px] text-indigo-800">VPS + Pension Reserve</div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
            <div className="text-[11px] font-medium text-emerald-900">Loans Given (+)</div>
            <div
              data-testid="total-loans-given"
              className="text-base font-bold text-emerald-900 font-mono tabular-nums"
            >
              +{formatPkr(netWorthSummary.loansGivenActive)}
            </div>
            <div className="text-[11px] text-emerald-800">Receivable cash</div>
          </div>

          <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-1">
            <div className="text-[11px] font-medium text-rose-900">Loans Borrowed (−)</div>
            <div
              data-testid="total-loans-borrowed"
              className="text-base font-bold text-rose-900 font-mono tabular-nums"
            >
              −{formatPkr(netWorthSummary.loansBorrowedActive)}
            </div>
            <div className="text-[11px] text-rose-800">Free Cash: {formatPkr(netWorthSummary.freeCashAllPortfolios)}</div>
          </div>
        </div>
      </section>

      {/* Emergency Fund, Retirement Reserves & Monthly Profile */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Emergency Reserve, Retirement Corpus &amp; Monthly Income Profile
              </h2>
              <p className="text-xs text-slate-500">
                Add manual bank emergency cash, Provident/Pension savings outside MUFAP, and your salary baseline
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveReserves} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="manual-emergency-cash" className="block text-xs font-medium text-slate-700 mb-1">
                Bank / Manual Emergency Cash (PKR)
              </label>
              <input
                id="manual-emergency-cash"
                data-testid="manual-emergency-cash-input"
                type="number"
                min="0"
                step="1000"
                value={emergencyManualInput}
                onChange={(e) => setEmergencyManualInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
              <div className="text-[11px] text-slate-500 mt-1 font-mono">
                + {formatPkr(netWorthSummary.liquidEmergencyFunds)} in Low-Risk Funds
              </div>
            </div>

            <div>
              <label htmlFor="emergency-target-months" className="block text-xs font-medium text-slate-700 mb-1">
                Emergency Target (Months of Expense)
              </label>
              <input
                id="emergency-target-months"
                type="number"
                min="1"
                max="36"
                value={emergencyMonthsInput}
                onChange={(e) => setEmergencyMonthsInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
              <div className="text-[11px] text-slate-500 mt-1 font-mono">
                Target: {formatPkr(expenseBudgetResult.emergencyFundRequired)}
              </div>
            </div>

            <div>
              <label htmlFor="manual-retirement-fund" className="block text-xs font-medium text-slate-700 mb-1">
                Employer PF / Other Retirement (PKR)
              </label>
              <input
                id="manual-retirement-fund"
                data-testid="manual-retirement-fund-input"
                type="number"
                min="0"
                step="1000"
                value={retirementManualInput}
                onChange={(e) => setRetirementManualInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
              <div className="text-[11px] text-slate-500 mt-1 font-mono">
                + {formatPkr(netWorthSummary.retirementVpsTotal)} in VPS Funds
              </div>
            </div>

            <div>
              <label htmlFor="monthly-salary-input" className="block text-xs font-medium text-slate-700 mb-1">
                Monthly Net Salary / Income (PKR)
              </label>
              <input
                id="monthly-salary-input"
                data-testid="wealth-monthly-salary-input"
                type="number"
                min="0"
                step="5000"
                value={salaryInput}
                onChange={(e) => setSalaryInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="monthly-expenses-input" className="block text-xs font-medium text-slate-700 mb-1">
                Monthly Living Expenses (PKR)
              </label>
              <input
                id="monthly-expenses-input"
                data-testid="wealth-monthly-expenses-input"
                type="number"
                min="0"
                step="2000"
                value={expensesInput}
                onChange={(e) => setExpensesInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="monthly-invest-input" className="block text-xs font-medium text-slate-700 mb-1">
                Monthly Investment Contribution (PKR)
              </label>
              <input
                id="monthly-invest-input"
                type="number"
                min="0"
                step="2000"
                value={extraInvestInput}
                onChange={(e) => setExtraInvestInput(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="current-age-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Age
                </label>
                <input
                  id="current-age-input"
                  type="number"
                  min="15"
                  max="85"
                  value={currentAgeInput}
                  onChange={(e) => setCurrentAgeInput(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="retire-age-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Retire Age
                </label>
                <input
                  id="retire-age-input"
                  type="number"
                  min="25"
                  max="95"
                  value={retirementAgeInput}
                  onChange={(e) => setRetirementAgeInput(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="exp-return-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Return%
                </label>
                <input
                  id="exp-return-input"
                  type="number"
                  step="0.5"
                  value={expectedReturnInput}
                  onChange={(e) => setExpectedReturnInput(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="inflation-pct-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Infl%
                </label>
                <input
                  id="inflation-pct-input"
                  type="number"
                  step="0.5"
                  value={inflationInput}
                  onChange={(e) => setInflationInput(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="swr-pct-input" className="block text-xs font-medium text-slate-700 mb-1">
                  SWR%
                </label>
                <input
                  id="swr-pct-input"
                  type="number"
                  step="0.25"
                  value={swrInput}
                  onChange={(e) => setSwrInput(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              data-testid="save-wealth-settings-btn"
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:opacity-50"
            >
              {savingSettings ? 'Saving Reserves & Profile...' : 'Save Reserves & Planning Assumptions'}
            </button>
          </div>
        </form>
      </section>

      {/* Loans Given (Receivables) & Loans Borrowed (Payables) Ledger */}
      <section
        data-testid="loans-ledger-section"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="p-6 border-b border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <HandCoins className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Personal Loans Ledger — Loans Given (+) &amp; Loans Borrowed (−)
                </h2>
                <p className="text-xs text-slate-500">
                  Track money lent to friends/family/partners and debt or Qarz-e-Hasna you need to repay
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
              <span>
                Receivable:{' '}
                <strong className="text-emerald-800">
                  +{formatPkr(netWorthSummary.loansGivenActive)}
                </strong>
              </span>
              <span>
                Payable:{' '}
                <strong className="text-rose-700">
                  −{formatPkr(netWorthSummary.loansBorrowedActive)}
                </strong>
              </span>
              <span>
                Net Loan Balance:{' '}
                <strong className={netLoanPosition >= 0 ? 'text-emerald-800' : 'text-rose-700'}>
                  {netLoanPosition >= 0 ? '+' : ''}
                  {formatPkr(netLoanPosition)}
                </strong>
              </span>
            </div>
          </div>

          {/* Add Loan Form */}
          <form onSubmit={handleAddLoan} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-3 items-end bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="lg:col-span-2">
              <label htmlFor="loan-direction" className="block text-xs font-medium text-slate-700 mb-1">
                Loan Type
              </label>
              <select
                id="loan-direction"
                data-testid="loan-direction-select"
                value={loanDirection}
                onChange={(e) => setLoanDirection(e.target.value as LoanDirection)}
                className="w-full h-9 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
              >
                <option value="GIVEN">Given — To Collect (+)</option>
                <option value="BORROWED">Borrowed — To Return (−)</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <label htmlFor="loan-counterparty" className="block text-xs font-medium text-slate-700 mb-1">
                Person / Party Name
              </label>
              <input
                id="loan-counterparty"
                data-testid="loan-counterparty-input"
                type="text"
                placeholder="e.g. Bilal Ahmed / Family"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="loan-principal" className="block text-xs font-medium text-slate-700 mb-1">
                Amount (PKR)
              </label>
              <input
                id="loan-principal"
                data-testid="loan-principal-input"
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 150000"
                value={principalAmount}
                onChange={(e) => setPrincipalAmount(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="loan-date" className="block text-xs font-medium text-slate-700 mb-1">
                Date
              </label>
              <input
                id="loan-date"
                type="date"
                value={loanDate}
                onChange={(e) => setLoanDate(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="loan-due-date" className="block text-xs font-medium text-slate-700 mb-1">
                Due Date
              </label>
              <input
                id="loan-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={savingLoan}
              data-testid="add-loan-btn"
              className="h-9 px-4 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{savingLoan ? 'Saving...' : 'Add Loan'}</span>
            </button>

            <div className="sm:col-span-2 lg:col-span-6">
              <input
                type="text"
                aria-label="Loan note"
                placeholder="Optional note (e.g. Qarz-e-Hasna, car financing balance)"
                value={loanNote}
                onChange={(e) => setLoanNote(e.target.value)}
                className="w-full h-8 px-3 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="lg:col-span-2 flex items-center gap-2 text-xs">
              <label htmlFor="loan-profit-pct" className="text-slate-600 whitespace-nowrap">
                Profit/Markup %:
              </label>
              <input
                id="loan-profit-pct"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={profitRatePct}
                onChange={(e) => setProfitRatePct(e.target.value)}
                className="w-20 h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </form>

          {loanError && (
            <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {loanError}
            </p>
          )}

          {/* Filter Tabs */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
            {(
              [
                { id: 'ALL', label: `All (${loans.length})` },
                { id: 'GIVEN', label: `Loans Given (${loans.filter((l) => l.direction === 'GIVEN').length})` },
                { id: 'BORROWED', label: `Loans Borrowed (${loans.filter((l) => l.direction === 'BORROWED').length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setLoanFilter(f.id)}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  loanFilter === f.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm" data-testid="loans-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Counterparty &amp; Note</th>
                <th className="py-3 px-4">Date / Due</th>
                <th className="py-3 px-4 text-right">Principal</th>
                <th className="py-3 px-4 text-right">Remaining</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Repayment &amp; Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleLoans.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-slate-500">
                    No loan entries yet. Add loans given to others or loans you need to return above.
                  </td>
                </tr>
              ) : (
                visibleLoans.map((loan) => (
                  <tr key={loan.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          loan.direction === 'GIVEN' ? 'text-emerald-800' : 'text-rose-700'
                        }`}
                      >
                        {loan.direction === 'GIVEN' ? (
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {loan.direction === 'GIVEN' ? 'Given (+)' : 'Borrowed (−)'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{loan.counterparty}</div>
                      {loan.note && (
                        <div className="text-xs text-slate-500 truncate max-w-[200px]">
                          {loan.note}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      <div>{loan.loanDate}</div>
                      {loan.dueDate && (
                        <div className="text-[11px] text-slate-500">Due {loan.dueDate}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatPkr(loan.principalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatPkr(loan.remainingAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          loan.status === 'SETTLED' ? 'text-slate-500' : 'text-emerald-800'
                        }
                      >
                        {loan.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {loan.status === 'ACTIVE' && (
                          <>
                            <input
                              type="number"
                              min="1"
                              placeholder="Pay PKR"
                              aria-label={`Repayment amount for ${loan.counterparty}`}
                              value={repayAmountMap[loan.id] ?? ''}
                              onChange={(e) =>
                                setRepayAmountMap((prev) => ({
                                  ...prev,
                                  [loan.id]: e.target.value,
                                }))
                              }
                              className="w-24 h-7 px-2 text-xs font-mono tabular-nums border border-slate-300 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => handleRecordLoanPayment(loan)}
                              className="px-2 py-1 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                            >
                              Pay
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleSettleLoan(loan)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded hover:bg-slate-200"
                        >
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>{loan.status === 'SETTLED' ? 'Reopen' : 'Settle'}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete loan ${loan.counterparty}`}
                          onClick={() => onDeleteLoan(loan.id)}
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}

      {showCalculators && (
        <>
          {/* Interactive 4-Tab Financial Calculator Studio */}
          <section
            data-testid="financial-calculators-studio"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Financial Planning Calculators (FIRE · Retirement · Invest by Salary · Expense Budget)
              </h2>
              <p className="text-xs text-slate-500">
                Live projections synced to your consolidated Net Worth ({formatPkr(netWorthSummary.netWorth)}), Salary, and PSX assumptions
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg text-xs">
            {(
              [
                { id: 'FIRE', label: 'FIRE Calculator', icon: Flame },
                { id: 'RETIREMENT', label: 'Retirement Fund', icon: PiggyBank },
                { id: 'INVEST_SALARY', label: 'Invest by Salary', icon: Wallet },
                { id: 'EXPENSE_SALARY', label: 'Expense & Salary', icon: Calculator },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`calc-tab-${tab.id}`}
                  onClick={() => setCalcTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    calcTab === tab.id
                      ? 'bg-emerald-800 text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {mode === 'CALCULATORS' && (
          <form
            onSubmit={handleSaveReserves}
            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Calculator Baseline Assumptions (Synced with your Wealth Profile)
              </span>
              <button
                type="submit"
                disabled={savingSettings}
                className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:opacity-50"
              >
                {savingSettings ? 'Saving...' : 'Save Assumptions'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
              <div>
                <label htmlFor="calc-salary" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Salary (PKR/mo)
                </label>
                <input
                  id="calc-salary"
                  type="number"
                  min="0"
                  step="5000"
                  value={salaryInput}
                  onChange={(e) => setSalaryInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-expenses" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Expenses (PKR/mo)
                </label>
                <input
                  id="calc-expenses"
                  type="number"
                  min="0"
                  step="2000"
                  value={expensesInput}
                  onChange={(e) => setExpensesInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-invest" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Monthly SIP (PKR)
                </label>
                <input
                  id="calc-invest"
                  type="number"
                  min="0"
                  step="2000"
                  value={extraInvestInput}
                  onChange={(e) => setExtraInvestInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-age" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Current Age
                </label>
                <input
                  id="calc-age"
                  type="number"
                  min="15"
                  max="85"
                  value={currentAgeInput}
                  onChange={(e) => setCurrentAgeInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-retire-age" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Retire Age
                </label>
                <input
                  id="calc-retire-age"
                  type="number"
                  min="25"
                  max="95"
                  value={retirementAgeInput}
                  onChange={(e) => setRetirementAgeInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-return" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Return %
                </label>
                <input
                  id="calc-return"
                  type="number"
                  step="0.5"
                  value={expectedReturnInput}
                  onChange={(e) => setExpectedReturnInput(e.target.value)}
                  className="w-full h-8 px-2 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="calc-swr" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Infl / SWR %
                </label>
                <div className="grid grid-cols-2 gap-1">
                  <input
                    aria-label="Inflation %"
                    type="number"
                    step="0.5"
                    value={inflationInput}
                    onChange={(e) => setInflationInput(e.target.value)}
                    className="w-full h-8 px-1.5 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    aria-label="Safe withdrawal %"
                    type="number"
                    step="0.25"
                    value={swrInput}
                    onChange={(e) => setSwrInput(e.target.value)}
                    className="w-full h-8 px-1.5 font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </form>
        )}

        {/* Tab 1: FIRE Calculator */}
        {calcTab === 'FIRE' && (
          <div data-testid="calc-panel-FIRE" className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                <div className="text-xs font-medium text-emerald-900">Standard FIRE Number</div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(fireResult.fireNumber)}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  At {liveDraftSettings.safeWithdrawalPct}% SWR · {formatPkr(fireResult.monthlyPassiveIncomeAtFire)}/mo
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Projected Years to FIRE</div>
                <div className="text-xl font-bold text-emerald-800 font-mono tabular-nums">
                  {fireResult.yearsToFire !== null
                    ? `${fireResult.yearsToFire} yrs (Age ${fireResult.fireAge})`
                    : '> 35 yrs'}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  Inflation-adjusted real basis ({liveDraftSettings.inflationPct}% infl)
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Current Progress</div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {fireResult.progressPct.toFixed(1)}%
                </div>
                <div className="h-2 bg-slate-200 rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-emerald-700 rounded-full"
                    style={{ width: `${Math.min(100, fireResult.progressPct)}%` }}
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Lean / Fat FIRE Targets</div>
                <div className="text-xs font-mono tabular-nums text-slate-800 space-y-1 mt-1">
                  <div>Lean FIRE (0.75x): {formatPkr(fireResult.leanFireNumber)}</div>
                  <div>Fat FIRE (1.5x): {formatPkr(fireResult.fatFireNumber)}</div>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">Milestone Year</th>
                    <th className="py-2.5 px-4">Age</th>
                    <th className="py-2.5 px-4 text-right">Total Contributed</th>
                    <th className="py-2.5 px-4 text-right">Nominal Portfolio</th>
                    <th className="py-2.5 px-4 text-right">Real Value (Today&apos;s PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {fireResult.rows
                    .filter((r) => [0, 3, 5, 10, 15, 20, 25, 30].includes(r.year))
                    .map((r) => (
                      <tr key={r.year} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-sans font-medium text-slate-800">
                          Year +{r.year}
                        </td>
                        <td className="py-2 px-4 text-slate-600">{r.age}</td>
                        <td className="py-2 px-4 text-right text-slate-600">
                          {formatPkr(r.totalContributions)}
                        </td>
                        <td className="py-2 px-4 text-right font-semibold text-slate-900">
                          {formatPkr(r.portfolioValue)}
                        </td>
                        <td
                          className={`py-2 px-4 text-right font-semibold ${
                            r.realValue >= fireResult.fireNumber
                              ? 'text-emerald-800'
                              : 'text-slate-700'
                          }`}
                        >
                          {formatPkr(r.realValue)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Retirement Fund Calculator */}
        {calcTab === 'RETIREMENT' && (
          <div data-testid="calc-panel-RETIREMENT" className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1">
                <div className="text-xs font-medium text-indigo-900">
                  Projected Nominal Corpus (Age {liveDraftSettings.retirementAge})
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(retirementResult.projectedNominalCorpus)}
                </div>
                <div className="text-[11px] text-indigo-800 font-mono">
                  Over {retirementResult.yearsToRetirement} yrs @ {liveDraftSettings.expectedAnnualReturnPct}%
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">
                  Real Corpus (Today&apos;s Purchasing Power)
                </div>
                <div className="text-xl font-bold text-emerald-800 font-mono tabular-nums">
                  {formatPkr(retirementResult.projectedInflationAdjustedCorpus)}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  Adjusted for {liveDraftSettings.inflationPct}% inflation
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">
                  Est. Monthly Islamic Pension
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(retirementResult.estimatedMonthlyPension)} / mo
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  In today&apos;s PKR ({liveDraftSettings.safeWithdrawalPct}% withdrawal)
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Compounded Growth Earned</div>
                <div className="text-xl font-bold text-emerald-800 font-mono tabular-nums">
                  +{formatPkr(retirementResult.totalInvestmentGrowth)}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  Contributed: {formatPkr(retirementResult.totalContributed)}
                </div>
              </div>
            </div>

            <div className="h-44 flex items-end gap-2 pt-4 pb-2 px-3 bg-slate-50 border border-slate-200 rounded-xl overflow-x-auto">
              {retirementResult.yearlyRows
                .filter(
                  (row, idx, arr) =>
                    idx === 0 ||
                    idx === arr.length - 1 ||
                    row.year % Math.max(1, Math.floor(arr.length / 8)) === 0,
                )
                .map((row) => {
                  const maxBal = Math.max(1, retirementResult.projectedNominalCorpus);
                  const barH = Math.max(6, (row.balance / maxBal) * 100);
                  return (
                    <div
                      key={row.year}
                      className="flex-1 min-w-[52px] h-full flex flex-col items-center justify-end gap-1"
                    >
                      <span className="text-[10px] font-mono text-slate-600">
                        {(row.balance / 1_000_000).toFixed(1)}M
                      </span>
                      <div className="w-full max-w-[38px] flex-1 flex items-end">
                        <div
                          className="w-full bg-indigo-600 rounded-t"
                          style={{ height: `${barH}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-600">
                        Age {row.age}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Tab 3: Invest Based on Salary Calculator */}
        {calcTab === 'INVEST_SALARY' && (
          <div data-testid="calc-panel-INVEST_SALARY" className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Customize Salary Split (% Auto-Normalized)
                </div>
                {(
                  [
                    { label: 'Living Essentials', val: essentialsPct, set: setEssentialsPct },
                    { label: 'Emergency Fund Top-up', val: emergencyPct, set: setEmergencyPct },
                    { label: 'PSX Shariah Equities', val: psxEquitiesPct, set: setPsxEquitiesPct },
                    { label: 'Retirement Fund (VPS)', val: retirementVpsPct, set: setRetirementVpsPct },
                    { label: 'Sadaqah & Goals', val: sadaqahGoalsPct, set: setSadaqahGoalsPct },
                  ] as const
                ).map((item) => (
                  <div key={item.label} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-700">{item.label}</span>
                      <span className="font-mono tabular-nums text-slate-900">{item.val}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={item.val}
                      onChange={(e) => item.set(Number(e.target.value))}
                      className="w-full accent-emerald-800"
                    />
                  </div>
                ))}
              </div>

              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                    <div className="text-[11px] font-medium text-emerald-900">
                      Monthly Total Invested ({salaryInvestPlan.savingsRatePct}%)
                    </div>
                    <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.totalMonthlyInvested)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500">PSX Equities / mo</div>
                    <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.psxEquitiesContribution)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500">VPS Retirement / mo</div>
                    <div className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.retirementVpsContribution)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500">Emergency Top-up / mo</div>
                    <div className="text-base font-semibold text-sky-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.emergencyContribution)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500">Essentials Budget</div>
                    <div className="text-base font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.essentialsAmount)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[11px] font-medium text-slate-500">Sadaqah &amp; Goals</div>
                    <div className="text-base font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {formatPkr(salaryInvestPlan.sadaqahOrGoalsContribution)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">5-Year SIP Wealth</div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">
                      {formatPkr(salaryInvestPlan.projected5YrCorpus)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">10-Year SIP Wealth</div>
                    <div className="text-base font-bold text-emerald-800 mt-0.5">
                      {formatPkr(salaryInvestPlan.projected10YrCorpus)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">20-Year SIP Wealth</div>
                    <div className="text-base font-bold text-emerald-900 mt-0.5">
                      {formatPkr(salaryInvestPlan.projected20YrCorpus)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Expense Based on Earning & Salary Calculator */}
        {calcTab === 'EXPENSE_SALARY' && (
          <div data-testid="calc-panel-EXPENSE_SALARY" className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Monthly Surplus</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    expenseBudgetResult.actualMonthlySurplus >= 0
                      ? 'text-emerald-800'
                      : 'text-rose-700'
                  }`}
                >
                  {expenseBudgetResult.actualMonthlySurplus >= 0 ? '+' : ''}
                  {formatPkr(expenseBudgetResult.actualMonthlySurplus)}
                </div>
                <div className="text-[11px] font-mono text-slate-600">
                  Savings Rate: {expenseBudgetResult.actualSavingsRatePct.toFixed(1)}% ·{' '}
                  {expenseBudgetResult.status === 'SURPLUS_HEALTHY'
                    ? 'Healthy'
                    : expenseBudgetResult.status === 'TIGHT_BUDGET'
                      ? 'Tight (<15%)'
                      : 'Deficit Alert'}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">50/30/20 Needs Cap</div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(expenseBudgetResult.recommendedNeeds)}
                </div>
                <div className="text-[11px] font-mono text-slate-600">
                  Wants: {formatPkr(expenseBudgetResult.recommendedWants)} · Savings:{' '}
                  {formatPkr(expenseBudgetResult.recommendedSavings)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-1">
                <div className="text-xs font-medium text-sky-900">
                  Required Emergency Buffer ({liveDraftSettings.emergencyTargetMonths} mo)
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatPkr(expenseBudgetResult.emergencyFundRequired)}
                </div>
                <div className="text-[11px] font-mono text-sky-800">
                  Current Reserve Covers {expenseBudgetResult.emergencyCoverageMonths} months
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs font-medium text-slate-500">Emergency Buffer Gap</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums ${
                    expenseBudgetResult.emergencyGapPkr === 0
                      ? 'text-emerald-800'
                      : 'text-amber-700'
                  }`}
                >
                  {expenseBudgetResult.emergencyGapPkr === 0
                    ? 'Fully Funded'
                    : formatPkr(expenseBudgetResult.emergencyGapPkr)}
                </div>
                <div className="text-[11px] text-slate-600">
                  Based on {formatPkr(liveDraftSettings.monthlyExpenses)}/mo expenses
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
