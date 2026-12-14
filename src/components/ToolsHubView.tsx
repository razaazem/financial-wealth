import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BadgeDollarSign,
  BarChart3,
  Briefcase,
  Calculator,
  Car,
  CheckCircle2,
  Coins,
  Compass,
  Droplets,
  Flame,
  Gauge,
  GitBranch,
  Home,
  Landmark,
  Layers,
  Percent,
  PiggyBank,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type {
  FundAccount,
  Kmi30Stock,
  LoanRecord,
  MarketOverviewData,
  PersonalAsset,
  PortfolioAccount,
  PsxHolding,
  TaxFilerStatus,
  WealthSettings,
} from '../types/portfolio';
import {
  calculateAverageBuyPrice,
  calculateBonusSharesAdjustment,
  calculateBusinessAopTax,
  calculateCagrTool,
  calculateCompoundInterestTool,
  calculateDcfIntrinsicValue,
  calculateDepreciation,
  calculateDividendTaxTool,
  calculateDripCompounding,
  calculateFibonacciLevels,
  calculateGoldValueFromUnits,
  calculateGordonDividendModel,
  calculateGrahamNumber,
  calculateGratuityTool,
  calculateInflationImpact,
  calculateLoanEmi,
  calculateNationalSavingsReturn,
  calculatePakistanSalaryTax,
  calculatePivotPoints,
  calculatePositionSize,
  calculatePropertyTax236CK,
  calculatePsxBrokerageFees,
  calculatePsxCapitalGainsTax,
  calculatePsxCircuitBreakerLimits,
  calculateRentalIncomeTax,
  calculateRightSharesTerp,
  calculateRiskRewardRatio,
  calculateRuleOf72,
  calculateShariahPurificationTool,
  calculateSipAndLumpsum,
  calculateSwpPlan,
  calculateTbillsYield,
  calculateVpsTaxCredit,
  calculateXirr,
  calculateZakatTool,
} from '../utils/financialCalculators';
import {
  computeFireProjection,
  computeFullNetWorthSummary,
  computeRetirementProjection,
  computeSalaryExpenseBudget,
  computeSalaryInvestmentPlan,
  formatPkr,
} from '../utils/portfolioMath';

export interface ToolDefinition {
  id: string;
  label: string;
  category: string;
  description: string;
  usesLiveData?: boolean;
  icon: LucideIcon;
}

const TOOL_CATEGORIES: {
  id: string;
  title: string;
  accentBg: string;
  accentText: string;
  badgeBg: string;
  iconBg: string;
  tools: ToolDefinition[];
}[] = [
  {
    id: 'tax',
    title: 'Tax & zakat',
    accentBg: 'bg-teal-50/70',
    accentText: 'text-teal-900',
    badgeBg: 'bg-teal-700',
    iconBg: 'bg-teal-100/80 text-teal-800',
    tools: [
      { id: 'salary_tax', label: 'Salary tax', category: 'Tax & zakat', description: 'Pakistan salaried income tax slabs & monthly withholding.', icon: Receipt },
      { id: 'business_tax', label: 'Business tax', category: 'Tax & zakat', description: 'Non-salaried / AOP individual tax calculation.', icon: Briefcase },
      { id: 'rental_tax', label: 'Rental tax', category: 'Tax & zakat', description: 'Section 155 Filer vs Non-Filer rental tax.', icon: Home },
      { id: 'cgt_tax', label: 'Capital gains', category: 'Tax & zakat', description: 'PSX securities capital gains tax (Sec 37A).', usesLiveData: true, icon: TrendingUp },
      { id: 'dividend_tax', label: 'Dividend tax', category: 'Tax & zakat', description: '15% Filer vs 30% Non-Filer dividend WHT.', usesLiveData: true, icon: Percent },
      { id: 'property_tax', label: 'Property tax', category: 'Tax & zakat', description: 'Sec 236C Seller & 236K Buyer withholding.', icon: Landmark },
      { id: 'zakat', label: 'Zakat', category: 'Tax & zakat', description: '2.5% annual Zakat on net wealth & silver nisab.', usesLiveData: true, icon: Coins },
      { id: 'purification', label: 'Purification', category: 'Tax & zakat', description: 'Shariah dividend non-compliant income charity share.', usesLiveData: true, icon: Droplets },
    ],
  },
  {
    id: 'trading',
    title: 'PSX trading',
    accentBg: 'bg-indigo-50/70',
    accentText: 'text-indigo-950',
    badgeBg: 'bg-indigo-700',
    iconBg: 'bg-indigo-100/80 text-indigo-800',
    tools: [
      { id: 'brokerage', label: 'Brokerage', category: 'PSX trading', description: 'PSX brokerage, CDC, NCCPL levy & Sindh SST breakdown.', usesLiveData: true, icon: Calculator },
      { id: 'avg_price', label: 'Average price', category: 'PSX trading', description: 'Weighted average cost across multiple buy tranches.', usesLiveData: true, icon: Layers },
      { id: 'position_size', label: 'Position size', category: 'PSX trading', description: 'Risk-controlled share count from stop-loss distance.', usesLiveData: true, icon: Compass },
      { id: 'risk_reward', label: 'Risk reward', category: 'PSX trading', description: 'R:R ratio & minimum win-rate required.', usesLiveData: true, icon: ShieldCheck },
      { id: 'pivot_points', label: 'Pivot points', category: 'PSX trading', description: 'Classic intraday S1–S3 and R1–R3 price zones.', usesLiveData: true, icon: GitBranch },
      { id: 'fibonacci', label: 'Fibonacci', category: 'PSX trading', description: '23.6% to 161.8% retracement & extension levels.', icon: Activity },
      { id: 'price_limits', label: 'Price limits', category: 'PSX trading', description: 'PSX daily upper/lower circuit breaker caps.', usesLiveData: true, icon: BarChart3 },
    ],
  },
  {
    id: 'growth',
    title: 'Returns & growth',
    accentBg: 'bg-emerald-50/70',
    accentText: 'text-emerald-950',
    badgeBg: 'bg-emerald-700',
    iconBg: 'bg-emerald-100/80 text-emerald-800',
    tools: [
      { id: 'sip', label: 'SIP', category: 'Returns & growth', description: 'Monthly systematic investment corpus builder.', icon: TrendingUp },
      { id: 'lumpsum', label: 'Lumpsum', category: 'Returns & growth', description: 'Single deposit future wealth projection.', icon: Wallet },
      { id: 'compound_interest', label: 'Compound interest', category: 'Returns & growth', description: 'Compounded profit across custom frequencies.', icon: Sparkles },
      { id: 'cagr', label: 'CAGR', category: 'Returns & growth', description: 'Annualized compound growth rate between two values.', icon: Gauge },
      { id: 'xirr', label: 'XIRR', category: 'Returns & growth', description: 'Money-weighted return for irregular cashflows.', icon: Activity },
      { id: 'stock_return', label: 'Stock return', category: 'Returns & growth', description: 'Total price + dividend yield return on a PSX stock.', usesLiveData: true, icon: BarChart3 },
      { id: 'kse100_return', label: 'KSE-100 return', category: 'Returns & growth', description: 'Benchmark index historical return impact.', usesLiveData: true, icon: TrendingUp },
      { id: 'inflation', label: 'Inflation', category: 'Returns & growth', description: 'Purchasing power & future cost equivalent.', icon: Flame },
      { id: 'rule_72', label: 'Rule of 72', category: 'Returns & growth', description: 'Years required to double or triple capital.', icon: Target },
      { id: 'swp', label: 'SWP', category: 'Returns & growth', description: 'Systematic monthly withdrawal sustainability check.', icon: PiggyBank },
    ],
  },
  {
    id: 'dividends',
    title: 'Dividends',
    accentBg: 'bg-rose-50/70',
    accentText: 'text-rose-950',
    badgeBg: 'bg-rose-700',
    iconBg: 'bg-rose-100/80 text-rose-800',
    tools: [
      { id: 'dividend_income', label: 'Dividend income', category: 'Dividends', description: 'Gross & WHT-adjusted annual payout for a scrip.', usesLiveData: true, icon: BadgeDollarSign },
      { id: 'dividend_yield', label: 'Dividend yield', category: 'Dividends', description: 'Yield on current market price vs yield on cost.', usesLiveData: true, icon: Percent },
      { id: 'drip', label: 'DRIP', category: 'Dividends', description: 'Compounding advantage when reinvesting payouts.', usesLiveData: true, icon: TrendingUp },
      { id: 'right_shares', label: 'Right shares', category: 'Dividends', description: 'Theoretical ex-rights price (TERP) & cost.', usesLiveData: true, icon: Layers },
      { id: 'bonus_shares', label: 'Bonus shares', category: 'Dividends', description: 'Post-bonus adjusted average cost per share.', icon: Award },
    ],
  },
  {
    id: 'valuation',
    title: 'Valuation',
    accentBg: 'bg-violet-50/70',
    accentText: 'text-violet-950',
    badgeBg: 'bg-violet-700',
    iconBg: 'bg-violet-100/80 text-violet-800',
    tools: [
      { id: 'intrinsic_value', label: 'Intrinsic value', category: 'Valuation', description: '5-year discounted cash flow fair value estimate.', usesLiveData: true, icon: Target },
      { id: 'graham_number', label: 'Graham number', category: 'Valuation', description: 'Benjamin Graham defensive value price & margin of safety.', usesLiveData: true, icon: Scale },
      { id: 'pe_ratio', label: 'P/E ratio', category: 'Valuation', description: 'Earnings multiple & implied earnings yield.', usesLiveData: true, icon: BarChart3 },
      { id: 'dividend_model', label: 'Dividend model', category: 'Valuation', description: 'Gordon growth perpetual dividend fair value.', usesLiveData: true, icon: Coins },
      { id: 'shariah_check', label: 'Shariah check', category: 'Valuation', description: 'AII/KMI 4-rule Shariah debt & income screening.', usesLiveData: true, icon: ShieldCheck },
      { id: 'compare_stocks', label: 'Compare stocks', category: 'Valuation', description: 'Side-by-side live fundamental comparison.', usesLiveData: true, icon: GitBranch },
    ],
  },
  {
    id: 'savings',
    title: 'Savings & bonds',
    accentBg: 'bg-amber-50/70',
    accentText: 'text-amber-950',
    badgeBg: 'bg-amber-700',
    iconBg: 'bg-amber-100/80 text-amber-800',
    tools: [
      { id: 'national_savings', label: 'National Savings', category: 'Savings & bonds', description: 'Behbood, Defence & Regular Income net profit.', icon: Landmark },
      { id: 'tbills', label: 'T-Bills', category: 'Savings & bonds', description: '3M, 6M & 12M Pakistan T-Bill annualized yield.', icon: Receipt },
      { id: 'pib_bonds', label: 'PIB bonds', category: 'Savings & bonds', description: 'Pakistan Investment Bond coupon & income stream.', icon: ShieldCheck },
      { id: 'term_deposit', label: 'Term deposit', category: 'Savings & bonds', description: 'Islamic bank Mudarabah certificate return.', icon: PiggyBank },
    ],
  },
  {
    id: 'planning',
    title: 'Planning',
    accentBg: 'bg-orange-50/70',
    accentText: 'text-orange-950',
    badgeBg: 'bg-orange-700',
    iconBg: 'bg-orange-100/80 text-orange-800',
    tools: [
      { id: 'goal_planner', label: 'Goal planner', category: 'Planning', description: 'Monthly SIP needed for a target milestone.', icon: Target },
      { id: 'fire_number', label: 'FIRE number', category: 'Planning', description: 'Financial Independence timeline synced with your wealth.', usesLiveData: true, icon: Flame },
      { id: 'retirement', label: 'Retirement', category: 'Planning', description: 'Nominal & inflation-adjusted retirement corpus.', usesLiveData: true, icon: PiggyBank },
      { id: 'vps_pension', label: 'VPS pension', category: 'Planning', description: 'Section 63 ITO instant income tax credit calculator.', icon: ShieldCheck },
      { id: 'invest_salary', label: 'Invest by salary', category: 'Planning', description: 'Monthly Shariah equity, emergency & VPS allocation.', usesLiveData: true, icon: Wallet },
      { id: 'expense_salary', label: 'Expense & salary', category: 'Planning', description: '50/30/20 surplus audit & emergency coverage.', usesLiveData: true, icon: Scale },
      { id: 'gratuity', label: 'Gratuity', category: 'Planning', description: 'End-of-service gratuity from basic salary & tenure.', icon: Award },
      { id: 'emergency_fund', label: 'Emergency fund', category: 'Planning', description: '6–12 month liquid Shariah safety buffer target.', usesLiveData: true, icon: ShieldCheck },
    ],
  },
  {
    id: 'loans',
    title: 'Loans',
    accentBg: 'bg-sky-50/70',
    accentText: 'text-sky-950',
    badgeBg: 'bg-sky-700',
    iconBg: 'bg-sky-100/80 text-sky-800',
    tools: [
      { id: 'loan_emi', label: 'Loan EMI', category: 'Loans', description: 'Monthly installment & total markup schedule.', icon: Calculator },
      { id: 'car_finance', label: 'Car finance', category: 'Loans', description: 'Auto Ijarah / diminishing musharakah installment.', icon: Car },
      { id: 'home_finance', label: 'Home finance', category: 'Loans', description: 'Apna Ghar / Islamic housing installment calculator.', icon: Home },
      { id: 'micro_finance', label: 'Micro finance', category: 'Loans', description: 'Short-tenure small enterprise installment estimate.', icon: Wallet },
      { id: 'depreciation', label: 'Depreciation', category: 'Loans', description: 'Straight-line vs reducing-balance asset write-down.', icon: TrendingUp },
    ],
  },
  {
    id: 'gold',
    title: 'Gold & currency',
    accentBg: 'bg-yellow-50/70',
    accentText: 'text-yellow-950',
    badgeBg: 'bg-yellow-700',
    iconBg: 'bg-yellow-100/80 text-yellow-800',
    tools: [
      { id: 'gold_price', label: 'Gold price', category: 'Gold & currency', description: '24K/22K/21K/18K valuation using live Sarafa rate.', usesLiveData: true, icon: Coins },
      { id: 'tola_gram', label: 'Tola to gram', category: 'Gold & currency', description: 'Convert Tola, Masha & Grams seamlessly.', usesLiveData: true, icon: Scale },
      { id: 'pkr_converter', label: 'PKR converter', category: 'Gold & currency', description: 'Convert USD, SAR, AED, GBP, EUR to PKR live.', usesLiveData: true, icon: BadgeDollarSign },
    ],
  },
];

const MOST_USED_IDS = [
  'salary_tax',
  'zakat',
  'cgt_tax',
  'brokerage',
  'sip',
  'dividend_income',
  'national_savings',
  'gold_price',
  'pkr_converter',
  'retirement',
];

const ALL_TOOLS: ToolDefinition[] = TOOL_CATEGORIES.flatMap((c) => c.tools);

interface ToolsHubViewProps {
  initialToolId?: string;
  taxFilerStatus: TaxFilerStatus;
  stocks: Kmi30Stock[];
  universeMap: Record<string, Kmi30Stock>;
  allHoldings: PsxHolding[];
  allFunds: FundAccount[];
  allPortfolios: PortfolioAccount[];
  personalAssets?: PersonalAsset[];
  loans: LoanRecord[];
  wealthSettings: WealthSettings;
  marketOverview: MarketOverviewData | null;
}

export function ToolsHubView({
  initialToolId = 'salary_tax',
  taxFilerStatus,
  stocks,
  universeMap,
  allHoldings,
  allFunds,
  allPortfolios,
  personalAssets = [],
  loans,
  wealthSettings,
  marketOverview,
}: ToolsHubViewProps) {
  const [selectedToolId, setSelectedToolId] = useState(initialToolId || 'salary_tax');

  const activeTool =
    ALL_TOOLS.find((t) => t.id === selectedToolId) ?? ALL_TOOLS[0];

  const liveGoldRate =
    marketOverview?.commodities.find((c) => c.id === 'GOLD_24K_TOLA')?.price ?? 284500;
  const liveSilverRate =
    marketOverview?.commodities.find((c) => c.id === 'SILVER_TOLA')?.price ?? 3450;
  const liveUsdPkr =
    marketOverview?.forexRates.find((f) => f.code === 'USD')?.sellPkr ?? 279.2;

  const netWorthSummary = useMemo(
    () =>
      computeFullNetWorthSummary({
        allHoldings,
        allFunds,
        allPortfolios,
        universeMap,
        loans,
        wealthSettings,
        personalAssets,
        goldTola24kPkr: liveGoldRate,
        silverTolaPkr: liveSilverRate,
      }),
    [
      allHoldings,
      allFunds,
      allPortfolios,
      universeMap,
      loans,
      wealthSettings,
      personalAssets,
      liveGoldRate,
      liveSilverRate,
    ],
  );

  // Interactive Calculator Input State
  const [selectedSymbol, setSelectedSymbol] = useState(
    allHoldings[0]?.symbol || stocks[0]?.symbol || 'MEBL',
  );
  const [compareSymbolB, setCompareSymbolB] = useState(stocks[1]?.symbol || 'SYS');
  const [amountA, setAmountA] = useState('2400000'); // e.g., salary / principal / investment
  const [amountB, setAmountB] = useState('25000'); // e.g., monthly SIP / cost / shares
  const [ratePct, setRatePct] = useState('18');
  const [yearsVal, setYearsVal] = useState('5');
  const [sideMode, setSideMode] = useState<'BUY' | 'SELL'>('BUY');
  const [filerMode, setFilerMode] = useState<TaxFilerStatus>(taxFilerStatus);
  const [purityKarat, setPurityKarat] = useState<24 | 22 | 21 | 18>(24);
  const [unitType, setUnitType] = useState<'TOLA' | 'GRAM'>('TOLA');
  const [fxCode, setFxCode] = useState('USD');
  const [nsScheme, setNsScheme] = useState<'BEHBOOD' | 'DEFENCE' | 'REGULAR' | 'SPECIAL_SAVINGS'>('BEHBOOD');
  const [tenorDays, setTenorDays] = useState<91 | 182 | 364>(182);
  const [priceHigh, setPriceHigh] = useState('320');
  const [priceLow, setPriceLow] = useState('260');
  const [priceClose, setPriceClose] = useState('295');

  const stockQuote = universeMap[selectedSymbol] || stocks[0];
  const stockQuoteB = universeMap[compareSymbolB] || stocks[1] || stockQuote;

  const liveDefaultsRef = useRef({
    price: stockQuote?.price ?? 220,
    charityPct: stockQuote?.shariahScreening.charityPurificationPct ?? 2.5,
    netWorth: netWorthSummary.netWorth || 2500000,
    monthlySalary: wealthSettings.monthlySalary || 200000,
  });
  liveDefaultsRef.current = {
    price: stockQuote?.price ?? 220,
    charityPct: stockQuote?.shariahScreening.charityPurificationPct ?? 2.5,
    netWorth: netWorthSummary.netWorth || 2500000,
    monthlySalary: wealthSettings.monthlySalary || 200000,
  };

  const selectTool = useCallback((toolId: string) => {
    setSelectedToolId(toolId);
    const { price, charityPct, netWorth, monthlySalary } = liveDefaultsRef.current;

    // Smart sensible defaults per tool so outputs look immediately realistic
    if (toolId === 'salary_tax') {
      setAmountA(String(monthlySalary * 12));
    } else if (toolId === 'business_tax' || toolId === 'rental_tax') {
      setAmountA('1800000');
    } else if (toolId === 'cgt_tax') {
      setAmountA('250000');
      setYearsVal('2');
    } else if (toolId === 'dividend_tax' || toolId === 'purification') {
      setAmountA('120000');
      setRatePct(String(charityPct));
    } else if (toolId === 'property_tax') {
      setAmountA('25000000');
    } else if (toolId === 'zakat') {
      setAmountA(String(Math.round(netWorth)));
      setAmountB('190000');
    } else if (
      toolId === 'brokerage' ||
      toolId === 'avg_price' ||
      toolId === 'dividend_income' ||
      toolId === 'dividend_yield' ||
      toolId === 'stock_return' ||
      toolId === 'kse100_return' ||
      toolId === 'right_shares' ||
      toolId === 'bonus_shares'
    ) {
      setAmountA(String(price));
      setAmountB('1000');
      setRatePct('20');
    } else if (toolId === 'position_size' || toolId === 'risk_reward') {
      setAmountA('1000000');
      setRatePct('2');
      setPriceClose(String(price));
      setPriceLow(String(Number((price * 0.92).toFixed(2))));
      setPriceHigh(String(Number((price * 1.2).toFixed(2))));
    } else if (toolId === 'pivot_points' || toolId === 'fibonacci' || toolId === 'price_limits') {
      setPriceHigh(String(Number((price * 1.04).toFixed(2))));
      setPriceLow(String(Number((price * 0.96).toFixed(2))));
      setPriceClose(String(price));
    } else if (
      toolId === 'sip' ||
      toolId === 'lumpsum' ||
      toolId === 'compound_interest' ||
      toolId === 'goal_planner' ||
      toolId === 'swp'
    ) {
      setAmountA('500000');
      setAmountB('25000');
      setRatePct('18');
      setYearsVal('10');
    } else if (toolId === 'drip') {
      setAmountA('500000');
      setYearsVal('10');
    } else if (toolId === 'xirr') {
      setAmountA('500000');
      setRatePct('20');
    } else if (toolId === 'inflation') {
      setAmountA('1000000');
      setRatePct('10');
      setYearsVal('10');
    } else if (toolId === 'rule_72') {
      setRatePct('18');
    } else if (toolId === 'cagr') {
      setAmountA('1000000');
      setAmountB('2250000');
      setYearsVal('4');
    } else if (
      toolId === 'loan_emi' ||
      toolId === 'car_finance' ||
      toolId === 'home_finance' ||
      toolId === 'micro_finance'
    ) {
      setAmountA(toolId === 'home_finance' ? '12000000' : toolId === 'car_finance' ? '3500000' : '1000000');
      setRatePct('16');
      setYearsVal(toolId === 'home_finance' ? '15' : '5');
    } else if (toolId === 'depreciation') {
      setAmountA('2500000');
      setYearsVal('5');
    } else if (toolId === 'gratuity') {
      setAmountA(String(monthlySalary * 12));
      setYearsVal('5');
    } else if (toolId === 'gold_price' || toolId === 'tola_gram') {
      setAmountA('2');
      setUnitType('TOLA');
      setPurityKarat(24);
    } else if (toolId === 'pkr_converter') {
      setAmountA('1000');
      setFxCode('USD');
    } else if (toolId === 'vps_pension') {
      setAmountA(String(monthlySalary * 12));
      setAmountB('400000');
    } else if (toolId === 'national_savings' || toolId === 'pib_bonds' || toolId === 'term_deposit') {
      setAmountA('2000000');
      setRatePct('13.5');
    } else if (toolId === 'tbills') {
      setAmountA('1000000');
      setAmountB('938000');
      setTenorDays(182);
    }
  }, []);

  useEffect(() => {
    selectTool(initialToolId || 'salary_tax');
  }, [initialToolId, selectTool]);

  // Render live output summary cards based on selectedToolId
  const renderToolPanel = () => {
    const a = Math.max(0, Number(amountA) || 0);
    const b = Math.max(0, Number(amountB) || 0);
    const r = Number(ratePct) || 0;
    const yrs = Math.max(1, Number(yearsVal) || 1);

    const kpiBox = (label: string, val: string, tone: 'neutral' | 'emerald' | 'rose' = 'neutral') => (
      <div
        key={label}
        className={`p-3.5 rounded-xl border ${
          tone === 'emerald'
            ? 'bg-emerald-50 border-emerald-200'
            : tone === 'rose'
              ? 'bg-rose-50 border-rose-200'
              : 'bg-slate-50 border-slate-200'
        }`}
      >
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {label}
        </p>
        <p
          className={`text-lg font-extrabold font-mono-num mt-0.5 ${
            tone === 'emerald'
              ? 'text-emerald-900'
              : tone === 'rose'
                ? 'text-rose-900'
                : 'text-slate-900'
          }`}
        >
          {val}
        </p>
      </div>
    );

    switch (selectedToolId) {
      case 'salary_tax': {
        const res = calculatePakistanSalaryTax(a);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Annual Taxable Salary (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center">
                <span className="text-slate-600">Applicable Slab: <strong className="text-slate-900">{res.slabLabel}</strong></span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Monthly Tax', formatPkr(res.monthlyTax), 'rose')}
              {kpiBox('Annual Tax', formatPkr(res.annualTax), 'rose')}
              {kpiBox('Effective Rate', `${res.effectiveRatePct}%`)}
              {kpiBox('Monthly Take-Home', formatPkr(res.netMonthlySalary), 'emerald')}
            </div>
          </div>
        );
      }

      case 'business_tax': {
        const res = calculateBusinessAopTax(a);
        return (
          <div className="space-y-4">
            <label className="block text-xs font-semibold text-slate-700 max-w-sm">
              Annual Net Business / AOP Income (PKR)
              <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Annual Tax Payable', formatPkr(res.annualTax), 'rose')}
              {kpiBox('Effective Rate', `${res.effectiveRatePct}%`)}
              {kpiBox('Net Retained Income', formatPkr(res.netAnnualIncome), 'emerald')}
              {kpiBox('Tax Slab', res.slabLabel)}
            </div>
          </div>
        );
      }

      case 'rental_tax': {
        const res = calculateRentalIncomeTax(a, filerMode);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Annual Gross Rent (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Tax Filer Status
                <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="FILER">ATL Filer</option>
                  <option value="NON_FILER">Non-Filer (2x WHT)</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Annual Rental Tax', formatPkr(res.annualTax), 'rose')}
              {kpiBox('Monthly WHT', formatPkr(res.monthlyTax))}
              {kpiBox('Effective Rate', `${res.effectiveRatePct}%`)}
              {kpiBox('Net Annual Rent', formatPkr(res.netAnnualRent), 'emerald')}
            </div>
          </div>
        );
      }

      case 'cgt_tax': {
        const res = calculatePsxCapitalGainsTax({ gainAmount: a, filerStatus: filerMode, holdingYears: yrs });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Realized Capital Gain (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Filer Status
                <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="FILER">Filer (15% Flat)</option>
                  <option value="NON_FILER">Non-Filer</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Holding Period (Years)
                <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('CGT Rate Applied', `${res.ratePct}%`)}
              {kpiBox('NCCPL Tax Withheld', formatPkr(res.taxAmount), 'rose')}
              {kpiBox('Net Profit Kept', formatPkr(res.netGain), 'emerald')}
            </div>
          </div>
        );
      }

      case 'dividend_tax': {
        const res = calculateDividendTaxTool(a, filerMode);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Gross Cash Dividend (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Filer Status
                <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="FILER">Filer (15% WHT)</option>
                  <option value="NON_FILER">Non-Filer (30% WHT)</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('WHT Rate', `${res.whtRatePct}%`)}
              {kpiBox('Withholding Tax', formatPkr(res.whtTax), 'rose')}
              {kpiBox('Net Dividend Credited', formatPkr(res.netDividend), 'emerald')}
            </div>
          </div>
        );
      }

      case 'property_tax': {
        const buyer = calculatePropertyTax236CK(a, filerMode, 'BUYER_236K');
        const seller = calculatePropertyTax236CK(a, filerMode, 'SELLER_236C');
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Property FBR / Fair Market Value (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Filer Status
                <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="FILER">ATL Filer</option>
                  <option value="NON_FILER">Non-Filer</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Buyer Tax (236K)', `${formatPkr(buyer.taxAmount)} (${buyer.ratePct}%)`, 'rose')}
              {kpiBox('Seller Tax (236C)', `${formatPkr(seller.taxAmount)} (${seller.ratePct}%)`, 'rose')}
              {kpiBox('Combined Transfer Tax', formatPkr(buyer.taxAmount + seller.taxAmount))}
              {kpiBox('Property Value', formatPkr(a), 'emerald')}
            </div>
          </div>
        );
      }

      case 'zakat': {
        const silverRate = marketOverview?.commodities.find((c) => c.id === 'SILVER_TOLA')?.price ?? 3450;
        const silverNisab = Math.round(52.5 * silverRate);
        const res = calculateZakatTool({
          cashAndSavings: netWorthSummary.bankCashTotal + netWorthSummary.manualEmergencyCash,
          psxAndFundsValue: a,
          goldSilverValue: netWorthSummary.goldSilverTotal,
          receivables: netWorthSummary.loansGivenActive,
          shortTermLiabilities: b,
          nisabThresholdPkr: silverNisab,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Total Zakatable Stocks, Funds & Wealth (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Deductible Short-Term Liabilities / Loans (PKR)
                <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Silver Nisab (52.5 Tola)', formatPkr(silverNisab))}
              {kpiBox('Net Zakatable Wealth', formatPkr(res.netZakatableWealth))}
              {kpiBox('Annual Zakat (2.5%)', formatPkr(res.zakatPayable), 'emerald')}
            </div>
          </div>
        );
      }

      case 'purification': {
        const res = calculateShariahPurificationTool(a, r);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Gross Dividend Received (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Non-Compliant Income Ratio (%)
                <input type="number" step="0.1" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Charity Purification Due', formatPkr(res.charityPurificationAmount), 'rose')}
              {kpiBox('Halal Retained Income', formatPkr(res.halalRetainedAmount), 'emerald')}
            </div>
          </div>
        );
      }

      case 'brokerage': {
        const res = calculatePsxBrokerageFees({ shares: b, price: a, side: sideMode });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                PSX Scrip
                <select value={selectedSymbol} onChange={(e) => {
                  const sym = e.target.value;
                  setSelectedSymbol(sym);
                  if (universeMap[sym]) setAmountA(String(universeMap[sym].price));
                }} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {stocks.slice(0, 45).map((s) => (
                    <option key={s.symbol} value={s.symbol}>{s.symbol} (PKR {s.price.toFixed(2)})</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Price (PKR)
                <input type="number" step="0.01" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Shares Quantity
                <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Side
                <select value={sideMode} onChange={(e) => setSideMode(e.target.value as 'BUY' | 'SELL')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="BUY">Buy Trade</option>
                  <option value="SELL">Sell Trade</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Gross Trade Value', formatPkr(res.tradeValue))}
              {kpiBox('Total Fees + CDC + SST', formatPkr(res.totalCharges), 'rose')}
              {kpiBox('Round-Trip Breakeven', `PKR ${res.breakevenPrice.toFixed(2)}`)}
              {kpiBox('Net Settlement', formatPkr(res.netCashImpact), 'emerald')}
            </div>
          </div>
        );
      }

      case 'avg_price': {
        const res = calculateAverageBuyPrice([
          { shares: b, price: a },
          { shares: Math.max(100, b * 0.5), price: Number((a * 0.92).toFixed(2)) },
        ]);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Initial Buy Price (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Initial Shares (2nd Lot simulated 50% @ -8% dip)
                <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Combined Shares', res.totalShares.toLocaleString())}
              {kpiBox('Total Cost Outlay', formatPkr(res.totalInvested))}
              {kpiBox('New Weighted Avg Price', `PKR ${res.weightedAvgPrice.toFixed(2)}`, 'emerald')}
            </div>
          </div>
        );
      }

      case 'position_size': {
        const res = calculatePositionSize({
          accountCapital: a,
          riskPerTradePct: r,
          entryPrice: Number(priceClose) || 220,
          stopLossPrice: Number(priceLow) || 200,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Account Capital (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Risk / Trade (%)
                <input type="number" step="0.5" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Entry Price
                <input type="number" value={priceClose} onChange={(e) => setPriceClose(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Stop-Loss Price
                <input type="number" value={priceLow} onChange={(e) => setPriceLow(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Max Capital at Risk', formatPkr(res.maxRiskAmountPkr), 'rose')}
              {kpiBox('Recommended Shares', `${res.recommendedShares.toLocaleString()} shares`, 'emerald')}
              {kpiBox('Position Capital', `${formatPkr(res.positionCapitalRequired)} (${res.portfolioAllocationPct}%)`)}
            </div>
          </div>
        );
      }

      case 'risk_reward': {
        const res = calculateRiskRewardRatio(Number(priceClose) || 220, Number(priceLow) || 200, Number(priceHigh) || 270);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Entry Price (PKR)
                <input type="number" value={priceClose} onChange={(e) => setPriceClose(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Stop Loss (PKR)
                <input type="number" value={priceLow} onChange={(e) => setPriceLow(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Target Price (PKR)
                <input type="number" value={priceHigh} onChange={(e) => setPriceHigh(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Risk / Share', `PKR ${res.riskPerShare} (-${res.riskPct}%)`, 'rose')}
              {kpiBox('Reward : Risk Ratio', `${res.ratio}:1`, 'emerald')}
              {kpiBox('Breakeven Win Rate', `${res.winRateBreakevenPct}%`)}
            </div>
          </div>
        );
      }

      case 'pivot_points': {
        const res = calculatePivotPoints(Number(priceHigh) || 250, Number(priceLow) || 210, Number(priceClose) || 235);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">High <input type="number" value={priceHigh} onChange={(e) => setPriceHigh(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Low <input type="number" value={priceLow} onChange={(e) => setPriceLow(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Close <input type="number" value={priceClose} onChange={(e) => setPriceClose(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Pivot (P)', `PKR ${res.pivot}`, 'emerald')}
              {kpiBox('R1 / R2', `${res.r1} / ${res.r2}`)}
              {kpiBox('S1 / S2', `${res.s1} / ${res.s2}`)}
              {kpiBox('R3 / S3', `${res.r3} / ${res.s3}`)}
            </div>
          </div>
        );
      }

      case 'fibonacci': {
        const levels = calculateFibonacciLevels(Number(priceHigh) || 320, Number(priceLow) || 210);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Swing High <input type="number" value={priceHigh} onChange={(e) => setPriceHigh(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Swing Low <input type="number" value={priceLow} onChange={(e) => setPriceLow(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {levels.slice(0, 5).map((lvl) => kpiBox(lvl.level, `PKR ${lvl.price}`))}
            </div>
          </div>
        );
      }

      case 'price_limits': {
        const res = calculatePsxCircuitBreakerLimits(Number(priceClose) || stockQuote?.price || 220);
        return (
          <div className="space-y-4">
            <label className="block text-xs font-semibold text-slate-700 max-w-xs">
              Previous Close Price (PKR)
              <input type="number" step="0.01" value={priceClose} onChange={(e) => setPriceClose(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Upper Lock (+7.5%)', `PKR ${res.upperLock.toFixed(2)}`, 'emerald')}
              {kpiBox('Lower Lock (-7.5%)', `PKR ${res.lowerLock.toFixed(2)}`, 'rose')}
              {kpiBox('Max Daily Swing', `±PKR ${res.tickMovePkr.toFixed(2)}`)}
            </div>
          </div>
        );
      }

      case 'sip':
      case 'lumpsum':
      case 'goal_planner': {
        const res = calculateSipAndLumpsum({
          initialLumpsum: selectedToolId === 'sip' ? 0 : a,
          monthlySip: selectedToolId === 'lumpsum' ? 0 : b,
          annualReturnPct: r,
          years: yrs,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Initial Deposit (PKR)
                <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Monthly SIP (PKR)
                <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Annual Return (%)
                <input type="number" step="0.5" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Horizon (Years)
                <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Total Contributed', formatPkr(res.totalInvested))}
              {kpiBox('Projected Corpus', formatPkr(res.futureValue), 'emerald')}
              {kpiBox('Wealth Gain', formatPkr(res.totalWealthGain), 'emerald')}
              {kpiBox('Money Multiple', `${res.wealthMultiplier}x`)}
            </div>
          </div>
        );
      }

      case 'compound_interest': {
        const res = calculateCompoundInterestTool(a, r, yrs, 12);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Principal (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Annual Rate (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Years <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Compounded Maturity Value', formatPkr(res.finalAmount), 'emerald')}
              {kpiBox('Total Profit Earned', formatPkr(res.interestEarned))}
            </div>
          </div>
        );
      }

      case 'cagr': {
        const res = calculateCagrTool(a, b > 0 ? b : a * 1.5, yrs);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Start Value (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">End Value (PKR) <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Years <input type="number" step="0.5" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Annualized CAGR', `${res.cagrPct}% / yr`, 'emerald')}
              {kpiBox('Cumulative Return', `${res.totalReturnPct}%`)}
              {kpiBox('Absolute Gain', formatPkr(res.absoluteGain))}
            </div>
          </div>
        );
      }

      case 'xirr': {
        const res = calculateXirr([
          { date: '2024-01-01', amount: -a },
          { date: '2025-01-01', amount: -(a * 0.5) },
          { date: '2026-01-01', amount: a * 1.5 * (1 + r / 100) },
        ]);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Initial Outflow (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Simulated Final Uplift (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Money-Weighted XIRR', res.xirrPct !== null ? `${res.xirrPct}% / yr` : '—', 'emerald')}
              {kpiBox('Net Cashflow Gain', formatPkr(res.netProfit))}
            </div>
          </div>
        );
      }

      case 'inflation': {
        const res = calculateInflationImpact(a, r, yrs);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Amount Today (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Annual CPI Inflation (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Years <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Future Equivalent Cost', formatPkr(res.futureCostEquivalent), 'rose')}
              {kpiBox('Real Purchasing Power', formatPkr(res.purchasingPowerTodayPkr))}
            </div>
          </div>
        );
      }

      case 'rule_72': {
        const res = calculateRuleOf72(r);
        return (
          <div className="space-y-4">
            <label className="block text-xs font-semibold text-slate-700 max-w-xs">
              Expected Annual Return (%)
              <input type="number" step="0.5" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Time to Double (2x)', `${res.yearsToDouble} years`, 'emerald')}
              {kpiBox('Time to Triple (3x)', `${res.yearsToTriple} years`)}
            </div>
          </div>
        );
      }

      case 'swp': {
        const res = calculateSwpPlan({
          initialCorpus: a,
          monthlyWithdrawal: b,
          annualReturnPct: r,
          years: yrs,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="text-xs font-semibold text-slate-700">Starting Corpus <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Monthly Withdrawal <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Annual Return (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Years <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Ending Corpus', formatPkr(res.endingCorpus), res.endingCorpus > 0 ? 'emerald' : 'rose')}
              {kpiBox('Total Withdrawn', formatPkr(res.totalWithdrawn))}
              {kpiBox('Depletion Point', res.exhaustedInMonths ? `${res.exhaustedInMonths} months` : 'Sustainable')}
            </div>
          </div>
        );
      }

      case 'dividend_income':
      case 'dividend_yield':
      case 'stock_return':
      case 'kse100_return': {
        const dps = stockQuote?.lastDps ?? 20;
        const px = stockQuote?.price ?? 220;
        const gross = b * dps;
        const tax = calculateDividendTaxTool(gross, filerMode);
        const yld = px > 0 ? (dps / px) * 100 : 0;
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                PSX Stock
                <select value={selectedSymbol} onChange={(e) => setSelectedSymbol(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {stocks.slice(0, 45).map((s) => (
                    <option key={s.symbol} value={s.symbol}>{s.symbol} · DPS PKR {s.lastDps}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Shares Held
                <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Filer Status
                <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="FILER">Filer (15% WHT)</option>
                  <option value="NON_FILER">Non-Filer (30% WHT)</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox('Live Price', `PKR ${px.toFixed(2)}`)}
              {kpiBox('Trailing Yield', `${yld.toFixed(2)}%`)}
              {kpiBox('Annual Gross Payout', formatPkr(gross))}
              {kpiBox('Net Cash Dividend', formatPkr(tax.netDividend), 'emerald')}
            </div>
          </div>
        );
      }

      case 'drip': {
        const res = calculateDripCompounding({
          initialInvestment: a,
          dividendYieldPct: stockQuote?.ratios.dividendYieldPct || 9,
          priceGrowthPct: 12,
          years: yrs,
          taxFilerStatus: filerMode,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Initial Investment <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Years <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Filer <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value="FILER">Filer</option><option value="NON_FILER">Non-Filer</option></select></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Without DRIP', formatPkr(res.endingValueWithoutDrip))}
              {kpiBox('With DRIP Reinvestment', formatPkr(res.endingValueWithDrip), 'emerald')}
              {kpiBox('Net Dividends Compounded', formatPkr(res.totalNetDividends))}
            </div>
          </div>
        );
      }

      case 'right_shares': {
        const res = calculateRightSharesTerp({
          currentPrice: a,
          rightPct: r,
          rightIssuePrice: Number((a * 0.7).toFixed(2)),
          sharesHeld: b,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Market Price <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Right Issue (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Shares Held <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Ex-Rights Price (TERP)', `PKR ${res.terpPrice}`, 'emerald')}
              {kpiBox('Entitled Rights', `${res.entitledRightShares} shares`)}
              {kpiBox('Subscription Cash Needed', formatPkr(res.subscriptionCost))}
            </div>
          </div>
        );
      }

      case 'bonus_shares': {
        const res = calculateBonusSharesAdjustment({
          sharesHeld: b,
          avgCost: a,
          bonusPct: r,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Current Avg Cost <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Shares Held <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Bonus Issue (%) <input type="number" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Bonus Shares Issued', `+${res.bonusSharesReceived} shares`)}
              {kpiBox('Total Shares After', res.totalSharesAfter.toLocaleString())}
              {kpiBox('Adjusted Avg Cost', `PKR ${res.adjustedAvgCost}`, 'emerald')}
            </div>
          </div>
        );
      }

      case 'intrinsic_value':
      case 'graham_number':
      case 'pe_ratio':
      case 'dividend_model':
      case 'shariah_check':
      case 'compare_stocks': {
        const qA = stockQuote;
        const eps = qA?.ratios.eps ?? 28;
        const pb = Math.max(0.2, qA?.ratios.pbRatio ?? 1.5);
        const bvps = (qA?.price ?? 220) / pb;
        const dcf = calculateDcfIntrinsicValue({
          currentEpsOrFcfPerShare: eps,
          growthRate5YrPct: 14,
          discountRatePct: 21,
          terminalGrowthPct: 6,
        });
        const graham = calculateGrahamNumber(eps, bvps, qA?.price ?? 220);
        const ddm = calculateGordonDividendModel((qA?.lastDps ?? 15) * 1.1, 20, 9);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Primary PSX Stock (Live Ratios)
                <select value={selectedSymbol} onChange={(e) => setSelectedSymbol(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {stocks.slice(0, 45).map((s) => (
                    <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Compare With Stock B
                <select value={compareSymbolB} onChange={(e) => setCompareSymbolB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {stocks.slice(0, 45).map((s) => (
                    <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox(`${qA.symbol} Live Price`, `PKR ${qA.price.toFixed(2)}`)}
              {kpiBox('DCF Intrinsic Value', `PKR ${dcf.intrinsicValuePerShare.toFixed(2)}`, 'emerald')}
              {kpiBox('Graham Fair Value', `PKR ${graham.grahamNumber.toFixed(2)}`)}
              {kpiBox(
                selectedToolId === 'compare_stocks'
                  ? `${stockQuoteB.symbol} P/E & Yield`
                  : selectedToolId === 'shariah_check'
                    ? 'Shariah Debt Ratio'
                    : 'DDM Fair Value',
                selectedToolId === 'compare_stocks'
                  ? `${stockQuoteB.ratios.peRatio.toFixed(1)}x · ${stockQuoteB.ratios.dividendYieldPct.toFixed(1)}%`
                  : selectedToolId === 'shariah_check'
                    ? `${qA.shariahScreening.debtToAssetsPct.toFixed(1)}% (<37% Pass)`
                    : ddm.fairValue !== null
                      ? `PKR ${ddm.fairValue.toFixed(2)}`
                      : 'N/A',
              )}
            </div>
          </div>
        );
      }

      case 'national_savings':
      case 'pib_bonds':
      case 'term_deposit': {
        const res = calculateNationalSavingsReturn({
          scheme: nsScheme,
          principal: a,
          filerStatus: filerMode,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Scheme
                <select value={nsScheme} onChange={(e) => setNsScheme(e.target.value as typeof nsScheme)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="BEHBOOD">Behbood / Pensioners (13.68% · 0% WHT)</option>
                  <option value="DEFENCE">Defence Savings (12.60%)</option>
                  <option value="REGULAR">Regular Income (11.88%)</option>
                  <option value="SPECIAL_SAVINGS">Special Savings (11.40%)</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">Principal (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Filer <select value={filerMode} onChange={(e) => setFilerMode(e.target.value as TaxFilerStatus)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value="FILER">Filer</option><option value="NON_FILER">Non-Filer</option></select></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Gross Rate', `${res.annualGrossRatePct}% (${res.whtRatePct}% WHT)`)}
              {kpiBox('Monthly Net Profit', formatPkr(res.monthlyNetProfit), 'emerald')}
              {kpiBox('Annual Net Profit', formatPkr(res.annualNetProfit))}
            </div>
          </div>
        );
      }

      case 'tbills': {
        const res = calculateTbillsYield({
          faceValue: a,
          purchasePrice: b > 0 && b < a ? b : a * 0.94,
          tenorDays,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Face Value (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Auction Bid Price <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Tenor <select value={tenorDays} onChange={(e) => setTenorDays(Number(e.target.value) as 91 | 182 | 364)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value={91}>3 Months (91d)</option><option value={182}>6 Months (182d)</option><option value={364}>12 Months (364d)</option></select></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Annualized Yield', `${res.annualizedYieldPct}% p.a.`, 'emerald')}
              {kpiBox('Maturity Discount Gain', formatPkr(res.discountGain))}
            </div>
          </div>
        );
      }

      case 'fire_number': {
        const res = computeFireProjection({
          currentCorpus: netWorthSummary.netWorth,
          monthlyExpenses: wealthSettings.monthlyExpenses,
          monthlyContribution: wealthSettings.extraMonthlyInvestment + 25000,
          annualReturnPct: wealthSettings.expectedAnnualReturnPct,
          inflationPct: wealthSettings.inflationPct,
          safeWithdrawalPct: wealthSettings.safeWithdrawalPct,
          currentAge: wealthSettings.currentAge,
        });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {kpiBox('Current Net Worth', formatPkr(netWorthSummary.netWorth))}
            {kpiBox('Target FIRE Corpus', formatPkr(res.fireNumber), 'emerald')}
            {kpiBox('Progress', `${res.progressPct}%`)}
            {kpiBox('Years to FIRE', res.yearsToFire !== null ? `${res.yearsToFire} yrs (Age ${res.fireAge})` : '35+ yrs')}
          </div>
        );
      }

      case 'retirement': {
        const res = computeRetirementProjection({
          currentRetirementBalance: netWorthSummary.totalRetirementWealth,
          monthlyContribution: wealthSettings.extraMonthlyInvestment + 25000,
          currentAge: wealthSettings.currentAge,
          retirementAge: wealthSettings.retirementAge,
          annualReturnPct: wealthSettings.expectedAnnualReturnPct,
          inflationPct: wealthSettings.inflationPct,
          safeWithdrawalPct: wealthSettings.safeWithdrawalPct,
        });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {kpiBox('Current VPS + Reserve', formatPkr(netWorthSummary.totalRetirementWealth))}
            {kpiBox(`Nominal @ Age ${wealthSettings.retirementAge}`, formatPkr(res.projectedNominalCorpus), 'emerald')}
            {kpiBox('Inflation-Adjusted Value', formatPkr(res.projectedInflationAdjustedCorpus))}
            {kpiBox('Est. Monthly Pension', formatPkr(res.estimatedMonthlyPension))}
          </div>
        );
      }

      case 'vps_pension': {
        const salTax = calculatePakistanSalaryTax(a);
        const res = calculateVpsTaxCredit({
          annualTaxableIncome: a,
          annualIncomeTax: salTax.annualTax,
          annualVpsContribution: b,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Annual Salary (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Annual VPS Deposit (PKR) <input type="number" value={amountB} onChange={(e) => setAmountB(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Sec 63 Eligible Limit (20%)', formatPkr(res.eligibleContributionLimit))}
              {kpiBox('Instant Tax Credit Refund', formatPkr(res.taxCreditPkr), 'emerald')}
              {kpiBox('Effective Tax Shield', `${res.effectiveInstantBonusPct}%`)}
            </div>
          </div>
        );
      }

      case 'invest_salary': {
        const res = computeSalaryInvestmentPlan({
          monthlySalary: wealthSettings.monthlySalary,
          expectedAnnualReturnPct: wealthSettings.expectedAnnualReturnPct,
        });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {kpiBox('Monthly Salary Base', formatPkr(res.monthlySalary))}
            {kpiBox('Monthly Total Invested', `${formatPkr(res.totalMonthlyInvested)} (${res.savingsRatePct}%)`, 'emerald')}
            {kpiBox('10-Year Corpus', formatPkr(res.projected10YrCorpus))}
            {kpiBox('20-Year Corpus', formatPkr(res.projected20YrCorpus), 'emerald')}
          </div>
        );
      }

      case 'expense_salary':
      case 'emergency_fund': {
        const res = computeSalaryExpenseBudget({
          monthlySalary: wealthSettings.monthlySalary,
          actualMonthlyExpenses: wealthSettings.monthlyExpenses,
          currentEmergencyReserve: netWorthSummary.totalEmergencyReserve,
          targetEmergencyMonths: wealthSettings.emergencyTargetMonths,
        });
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {kpiBox('Monthly Surplus', `${formatPkr(res.actualMonthlySurplus)} (${res.actualSavingsRatePct}%)`, res.actualMonthlySurplus >= 0 ? 'emerald' : 'rose')}
            {kpiBox('Current Liquid Reserve', formatPkr(netWorthSummary.totalEmergencyReserve))}
            {kpiBox(`${wealthSettings.emergencyTargetMonths}-Month Target`, formatPkr(res.emergencyFundRequired))}
            {kpiBox('Coverage Runway', `${res.emergencyCoverageMonths} months`)}
          </div>
        );
      }

      case 'gratuity': {
        const res = calculateGratuityTool(a / 12, yrs);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Annual Basic Salary (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Completed Years of Service <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {kpiBox('Eligibility', res.eligible ? 'Eligible (>=1 year)' : 'Requires 1+ year')}
              {kpiBox('Estimated End-of-Service Gratuity', formatPkr(res.totalGratuityPkr), 'emerald')}
            </div>
          </div>
        );
      }

      case 'loan_emi':
      case 'car_finance':
      case 'home_finance':
      case 'micro_finance': {
        const res = calculateLoanEmi({ principal: a, annualRatePct: r, tenureMonths: yrs * 12 });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Financed Amount (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Annual Profit / Rate (%) <input type="number" step="0.5" value={ratePct} onChange={(e) => setRatePct(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Tenure (Years) <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Monthly Installment', formatPkr(res.monthlyEmi), 'emerald')}
              {kpiBox('Total Markup / Profit', formatPkr(res.totalMarkupOrProfit), 'rose')}
              {kpiBox('Total Repayment', formatPkr(res.totalPayment))}
            </div>
          </div>
        );
      }

      case 'depreciation': {
        const res = calculateDepreciation({
          assetCost: a,
          salvageValue: a * 0.15,
          usefulLifeYears: yrs,
          method: 'REDUCING_BALANCE',
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Asset Cost (PKR) <input type="number" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Useful Life (Years) <input type="number" value={yearsVal} onChange={(e) => setYearsVal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Annual Depreciation Rate', `${res.annualRatePct}%`)}
              {kpiBox('Year 1 Depreciation', formatPkr(res.year1Depreciation), 'rose')}
              {kpiBox('Year 1 Ending Book Value', formatPkr(res.year1EndingBookValue), 'emerald')}
            </div>
          </div>
        );
      }

      case 'gold_price':
      case 'tola_gram': {
        const res = calculateGoldValueFromUnits({
          quantity: a,
          unit: unitType,
          purityKarat,
          rate24kPerTolaPkr: liveGoldRate,
        });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-semibold text-slate-700">Weight Quantity <input type="number" step="any" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Unit <select value={unitType} onChange={(e) => setUnitType(e.target.value as 'TOLA' | 'GRAM')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value="TOLA">Tola (11.6638g)</option><option value="GRAM">Gram</option></select></label>
              <label className="text-xs font-semibold text-slate-700">Purity <select value={purityKarat} onChange={(e) => setPurityKarat(Number(e.target.value) as 24 | 22 | 21 | 18)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value={24}>24K Pure</option><option value={22}>22K Standard</option><option value={21}>21K Jewelry</option><option value={18}>18K Jewelry</option></select></label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {kpiBox(`${purityKarat}K Rate / Tola`, formatPkr(res.ratePerTolaForPurity))}
              {kpiBox(`${purityKarat}K Rate / Gram`, formatPkr(res.ratePerGramForPurity))}
              {kpiBox('Converted Weight', `${res.totalTolas} Tola · ${res.totalGrams}g`)}
              {kpiBox('Total Gold Value', formatPkr(res.totalValuePkr), 'emerald')}
            </div>
          </div>
        );
      }

      case 'pkr_converter':
      default: {
        const fx =
          (marketOverview?.forexRates ?? []).find((f) => f.code === fxCode) ??
          { code: 'USD', name: 'US Dollar', buyPkr: liveUsdPkr - 1.5, sellPkr: liveUsdPkr };
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">Foreign Amount <input type="number" step="any" value={amountA} onChange={(e) => setAmountA(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num" /></label>
              <label className="text-xs font-semibold text-slate-700">Currency <select value={fxCode} onChange={(e) => setFxCode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">{(marketOverview?.forexRates ?? [{ code: 'USD', name: 'US Dollar' }]).map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kpiBox('Open Market Selling', `PKR ${fx.sellPkr.toFixed(2)}`)}
              {kpiBox('Converted Value (PKR)', formatPkr(a * fx.sellPkr), 'emerald')}
              {kpiBox('Buying Equivalent', formatPkr(a * fx.buyPkr))}
            </div>
          </div>
        );
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* MOST USED Strip */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-bold uppercase tracking-wider text-emerald-700">Most Used</span>
          <span className="text-slate-400">Jump straight in</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {MOST_USED_IDS.map((id) => {
            const tool = ALL_TOOLS.find((t) => t.id === id);
            if (!tool) return null;
            const Icon = tool.icon;
            const active = selectedToolId === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => selectTool(tool.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                    : 'bg-white border-slate-200 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/40'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tool.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Interactive Calculator Workspace */}
      <div className="bg-white border border-emerald-200 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                {activeTool.category}
              </span>
              {activeTool.usesLiveData && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3" /> Uses Live Market & Portfolio Data
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">{activeTool.label} Calculator</h3>
            <p className="text-xs text-slate-500">{activeTool.description}</p>
          </div>
        </div>
        {renderToolPanel()}
      </div>

      {/* ALL AT A GLANCE — 9-Category Financial Tools Board */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              All At A Glance
            </p>
            <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Every calculator on one board
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-600" /> Uses live data
            </span>
            <span className="text-slate-400">Select any tile above to run</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {TOOL_CATEGORIES.map((cat) => (
            <div
              key={cat.id}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
            >
              <div
                className={`px-4 py-2.5 flex items-center justify-between border-b border-slate-100 ${cat.accentBg}`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-current opacity-80" />
                  <h3 className={`text-xs font-bold ${cat.accentText}`}>{cat.title}</h3>
                </div>
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold text-white flex items-center justify-center ${cat.badgeBg}`}
                >
                  {cat.tools.length}
                </span>
              </div>

              <div className="p-3.5 grid grid-cols-4 gap-2.5">
                {cat.tools.map((tool) => {
                  const Icon = tool.icon;
                  const isActive = selectedToolId === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => selectTool(tool.id)}
                      title={tool.description}
                      className={`group flex flex-col items-center text-center p-1.5 rounded-xl transition ${
                        isActive ? 'bg-emerald-50 ring-1 ring-emerald-500' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition ${cat.iconBg}`}
                      >
                        <Icon className="w-4 h-4" />
                        {tool.usesLiveData && (
                          <span
                            aria-label="Uses live data"
                            className="w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white absolute -top-0.5 -right-0.5"
                          />
                        )}
                      </div>
                      <span className="mt-1.5 text-[11px] font-medium text-slate-700 leading-tight line-clamp-2">
                        {tool.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
