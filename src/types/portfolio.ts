export type TaxFilerStatus = 'FILER' | 'NON_FILER';

export type HoldingSource = 'MANUAL' | 'INVESTIFY_SNAP' | 'INVESTIFY_CSV' | 'SCREENER';

export type FundProvider = 'PQFT' | 'MAHAANA' | 'OTHER';

export type FundAccountType = 'MUTUAL_FUND' | 'RETIREMENT_VPS';

export type FundRiskProfile = 'LOW_RISK_SHARIAH' | 'BALANCED_SHARIAH' | 'EQUITY_SHARIAH';

export type FundUpdateSource = 'MANUAL' | 'SNAP_UPLOAD' | 'MUFAP_SYNC';

export type DividendStatus = 'PENDING_CONFIRMATION' | 'UPCOMING' | 'RECEIVED';

export type AlertType = 'PRICE_ABOVE' | 'PRICE_BELOW' | 'YIELD_ABOVE' | 'HOLDING_CAP';

export type ShariahIndexMembership = 'KMI_30' | 'KSE_100_SHARIAH' | 'KMI_ALL_SHARE' | 'PSX_ALL_SHARE';

export interface FinancialRatios {
  peRatio: number;
  eps: number;
  pbRatio: number;
  roePct: number;
  roaPct: number;
  dividendYieldPct: number;
  payoutRatioPct: number;
  debtToEquity: number;
  currentRatio: number;
  marketCapBln: number;
}

export interface ShariahScreening {
  debtToAssetsPct: number; // Must be < 37%
  nonCompliantInvPct: number; // Must be < 33%
  nonCompliantIncomePct: number; // Must be < 5%
  illiquidAssetsPct: number; // Must be >= 25%
  charityPurificationPct: number; // % of dividend to purify
  compliantStatus: 'KMI-30 Compliant' | 'KSE-100 Shariah' | 'KMI All-Share' | 'PSX Listed' | 'Shariah Screened';
}

export interface Kmi30Stock {
  symbol: string;
  name: string;
  sector: string;
  shariahCategory: string;
  indexMembership: ShariahIndexMembership;
  psxIndexWeightPct: number;
  price: number;
  change: number;
  changePct: number;
  oneYearChangePct?: number;
  volume: number;
  high52w: number;
  low52w: number;
  lastDps: number;
  nextExDate: string;
  isLivePsxDetected?: boolean;
  ratios: FinancialRatios;
  shariahScreening: ShariahScreening;
}

export type PortfolioStrategyType = 'LONG_TERM' | 'TRADING_SWING' | 'DIVIDEND_INCOME' | 'RETIREMENT';

export interface PortfolioAccount {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  strategyType?: PortfolioStrategyType;
  freeCash?: number;
  createdAt: string;
}

export type TradeSide = 'BUY' | 'SELL';

export interface TradeTransaction {
  id: string;
  ownerId: string;
  portfolioId: string;
  symbol: string;
  side: TradeSide;
  shares: number;
  price: number;
  totalAmount: number;
  realizedPnl: number;
  tradeDate: string;
  note: string;
}

export interface PsxHolding {
  id: string;
  ownerId: string;
  portfolioId?: string;
  symbol: string;
  name: string;
  sector: string;
  shariahCategory: string;
  shares: number;
  avgCost: number;
  currentPrice: number;
  isKmi30: boolean;
  source: HoldingSource;
}

export interface FundAccount {
  id: string;
  ownerId: string;
  portfolioId?: string;
  provider: FundProvider;
  fundName: string;
  accountType: FundAccountType;
  riskProfile: FundRiskProfile;
  units: number;
  nav: number;
  investedAmount: number;
  currentValue: number;
  purchaseDate?: string;
  lastUpdatedSource: FundUpdateSource;
  mufapFundCode?: string;
  manualNavLocked?: boolean;
}

export type PersonalAssetCategory =
  | 'GOLD_SILVER'
  | 'BANK_CASH'
  | 'NATIONAL_SAVINGS'
  | 'PRIZE_BONDS'
  | 'REAL_ESTATE'
  | 'CRYPTO_FOREX'
  | 'VEHICLES_BUSINESS'
  | 'OTHER_ASSET';

export interface PersonalAsset {
  id: string;
  ownerId: string;
  category: PersonalAssetCategory;
  name: string;
  quantity: number;
  unitLabel: string;
  unitPricePkr: number;
  currentValue: number;
  investedAmount: number;
  institutionOrLocation: string;
  purchaseDate: string;
  autoSyncMarket?: boolean;
  note: string;
}

export interface DividendRecord {
  id: string;
  ownerId: string;
  portfolioId?: string;
  symbol: string;
  exDate: string;
  payoutDate: string;
  dps: number;
  sharesHeld: number;
  grossAmount: number;
  whtRate: number;
  netAmount: number;
  status: DividendStatus;
}

export interface PriceAlert {
  id: string;
  ownerId: string;
  portfolioId?: string;
  symbol: string;
  alertType: AlertType;
  threshold: number;
  isActive: boolean;
  note: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  taxFilerStatus: TaxFilerStatus;
  minStockTarget: number;
  maxStockCap: number;
}

export interface EvaluatedAlert {
  alert: PriceAlert;
  triggered: boolean;
  currentMetricValue: number;
  reason: string;
}

export interface ShariahCategorySlice {
  category: string;
  marketValue: number;
  costBasis: number;
  weightPct: number;
  stockCount: number;
  symbols: string[];
}

export interface PortfolioSummary {
  totalNetWorth: number;
  freeCash: number;
  totalWealthInclCash: number;
  psxMarketValue: number;
  psxCostBasis: number;
  psxUnrealizedPnl: number;
  psxUnrealizedPnlPct: number;
  fundsTotalValue: number;
  fundsTotalInvested: number;
  fundsPnl: number;
  fundsPnlPct: number;
  receivedDividendsNet: number;
  upcomingDividendsNet: number;
  projectedAnnualDividendNet: number;
  portfolioDividendYieldPct: number;
  shariahPurificationDue: number;
  distinctStockCount: number;
  stockCapStatus: 'UNDER_TARGET' | 'OPTIMAL_10_12' | 'OVER_CAP';
}

export interface FundAssetSlice {
  label: string;
  pct: number;
  bucket: 'SUKUK_GOV' | 'ISLAMIC_BANK' | 'CORPORATE_SUKUK' | 'SHARIAH_EQUITY' | 'CASH';
}

export interface FundTopHolding {
  name: string;
  symbol?: string;
  sector: string;
  pct: number;
}

export interface MufapFundNav {
  fundCode: string;
  fundName: string;
  provider: FundProvider;
  amcName?: string;
  category: string;
  isShariah?: boolean;
  riskProfileLabel?: string;
  nav: number;
  ytdReturnPct: number;
  oneYearReturnPct?: number;
  validityDate: string;
  source: 'LIVE_MUFAP' | 'REFERENCE';
  aumBln?: number;
  expenseRatioPct?: number;
  assetAllocation?: FundAssetSlice[];
  topHoldings?: FundTopHolding[];
}

export type PsxIndexCode =
  | 'KMI30'
  | 'KSE100'
  | 'KMIALLSHR'
  | 'MZNPETF'
  | 'ALLSHR'
  | 'PSXDIV20';

export interface PsxIndexQuote {
  code: PsxIndexCode;
  name: string;
  points: number;
  changePct: number;
  ytdReturnPct: number;
  color: string;
}

export interface DividendAnnouncement {
  symbol: string;
  dps: number;
  exDate: string;
  payoutDate: string;
  title: string;
  source: 'LIVE_DPS_PSX' | 'PSX_SCHEDULE';
}

export type PsxAnnouncementCategory =
  | 'AGM'
  | 'EOGM'
  | 'BOOK_CLOSURE'
  | 'PAYOUT'
  | 'BOARD_MEETING'
  | 'FINANCIAL_RESULTS'
  | 'NOTICE';

export interface PsxCorporateAnnouncement {
  id: string;
  symbol: string;
  title: string;
  category: PsxAnnouncementCategory;
  date: string;
  url: string;
  isShariahTop40: boolean;
  source: 'LIVE_DPS_PSX' | 'PSX_SCHEDULE';
}

export interface MarketSyncStatus {
  psxSource: 'LIVE_DPS_PSX' | 'REFERENCE_SNAPSHOT';
  mufapSource: 'LIVE_MUFAP' | 'REFERENCE_SNAPSHOT';
  lastSyncedAt: string;
  kmi30IndexPoints: number;
  kmi30ChangePct: number;
  kse100IndexPoints?: number;
  kse100ChangePct?: number;
  psxSymbolCount?: number;
  mufapFundCount?: number;
  indices?: PsxIndexQuote[];
}

export interface ExtractedHoldingDraft {
  symbol: string;
  name?: string;
  shares: number;
  avgCost: number;
  currentPrice?: number;
}

export interface ExtractedFundDraft {
  provider: FundProvider;
  fundName: string;
  accountType: FundAccountType;
  riskProfile: FundRiskProfile;
  units: number;
  nav: number;
  investedAmount: number;
  currentValue: number;
  purchaseDate?: string;
}

export interface ExtractedNavUpdate {
  provider: FundProvider;
  fundName: string;
  nav: number;
  validityDate?: string;
}

export type HoldingImportResolution = 'REPLACE_TOTAL' | 'ADD_NEW_ONLY' | 'SKIP';

export interface ExtractedPersonalAssetDraft {
  category: PersonalAssetCategory;
  name: string;
  quantity: number;
  unitLabel: string;
  unitPricePkr: number;
  currentValue: number;
  investedAmount: number;
  institutionOrLocation?: string;
}

export interface SnapshotExtractionResponse {
  snapshotType:
    | 'INVESTIFY_PSX'
    | 'MUFAP_FUNDS'
    | 'PQFT_MUTUAL_FUND'
    | 'MAHAANA_RETIREMENT'
    | 'EXCEL_CSV'
    | 'PDF_STATEMENT'
    | 'MIXED';
  summaryNote: string;
  holdings: ExtractedHoldingDraft[];
  funds: ExtractedFundDraft[];
  personalAssets?: ExtractedPersonalAssetDraft[];
  navUpdates?: ExtractedNavUpdate[];
}

export interface SectorClusterStock {
  holding: PsxHolding;
  quote?: Kmi30Stock;
  livePrice: number;
  marketValue: number;
  weightPct: number;
  peRatio: number;
  eps: number;
  roePct: number;
  dividendYieldPct: number;
  debtToAssetsPct: number;
  nonCompliantIncomePct: number;
  charityPurificationPct: number;
  annualPurificationPkr: number;
  shariahPass: boolean;
}

export interface SectorComplianceCluster {
  category: string;
  marketValue: number;
  weightPct: number;
  weightedPe: number;
  weightedRoePct: number;
  weightedYieldPct: number;
  weightedDebtToAssetsPct: number;
  stocks: SectorClusterStock[];
}

export interface PortfolioShariahAnalysis {
  totalEquityValue: number;
  kmiVerifiedCount: number;
  nonKmiCount: number;
  allFourRulesPassCount: number;
  weightedPe: number;
  weightedPb: number;
  weightedRoePct: number;
  weightedRoaPct: number;
  weightedYieldPct: number;
  weightedPayoutPct: number;
  weightedDebtToEquity: number;
  weightedCurrentRatio: number;
  weightedDebtToAssetsPct: number;
  weightedNonCompliantInvPct: number;
  weightedNonCompliantIncomePct: number;
  weightedIlliquidAssetsPct: number;
  weightedPurificationPct: number;
  totalAnnualPurificationPkr: number;
  sectorClusters: SectorComplianceCluster[];
}

export type RebalanceStrategy =
  | 'PSX_INDEX_WEIGHT'
  | 'SECTOR_BALANCED'
  | 'EQUAL_WEIGHT'
  | 'DIVIDEND_TILT'
  | 'CORE_SATELLITE'
  | 'RISK_PARITY'
  | 'BARBELL'
  | 'CUSTOM';

export type RebalanceAction = 'BUY' | 'TRIM' | 'HOLD';

export interface RebalanceRow {
  symbol: string;
  name: string;
  shariahCategory: string;
  livePrice: number;
  currentShares: number;
  currentValue: number;
  currentWeightPct: number;
  psxBenchmarkWeightPct: number;
  targetWeightPct: number;
  driftPct: number;
  idealTargetValue: number;
  targetValue: number;
  targetShares: number;
  deltaShares: number;
  deltaPkr: number;
  action: RebalanceAction;
}

export interface RebalancePlanSummary {
  strategy: RebalanceStrategy;
  buyOnly: boolean;
  additionalCashPkr: number;
  currentEquityTotal: number;
  projectedEquityTotal: number;
  totalBuyPkr: number;
  totalTrimPkr: number;
  estimatedResidualCash: number;
  maxDriftPct: number;
  rows: RebalanceRow[];
}

export type CapitalAllocationMode = 'SMART_ANALYSIS' | 'EQUITY_ONLY';

export interface CapitalDeploymentPlan {
  newMoneyPkr: number;
  allocationMode: CapitalAllocationMode;
  totalPortfolioWealthBefore: number;
  totalPortfolioWealthAfter: number;
  currentLiquidEmergencyPkr: number;
  recommendedEmergencyTargetPkr: number;
  emergencyShortfallPkr: number;
  emergencyFundAddPkr: number;
  emergencyFundAddPct: number;
  emergencyReason: string;
  currentFreeCashPkr: number;
  recommendedCashCushionPkr: number;
  cashShortfallPkr: number;
  plannedCashReserveAddPkr: number;
  roundingResidualCashPkr: number;
  totalCashReserveAddPkr: number;
  cashReserveAddPct: number;
  cashReason: string;
  targetEquityDeployPkr: number;
  actualEquityInvestedPkr: number;
  equityDeployPct: number;
  rebalancePlan: RebalancePlanSummary;
}

export interface DiversificationSuggestion {
  stock: Kmi30Stock;
  reason: string;
  categoryBenchmarkWeightPct: number;
  portfolioCategoryWeightPct: number;
  suggestedWeightPct: number;
}

export type ChartTimeframe = '1M' | '3M' | '6M' | '1Y';

export interface PortfolioSeriesPoint {
  label: string;
  portfolioValue: number;
  benchmarkValue: number;
  portfolioReturnPct: number;
  benchmarkReturnPct: number;
  indexValues?: Record<PsxIndexCode, number>;
  indexReturnsPct?: Record<PsxIndexCode, number>;
}

export interface MonthlyDividendPoint {
  monthKey: string;
  label: string;
  receivedNet: number;
  upcomingNet: number;
  symbols: string[];
}

export interface LookThroughStockExposure {
  symbol: string;
  name: string;
  directValue: number;
  fundIndirectValue: number;
  totalValue: number;
  combinedWeightPct: number;
}

export type LoanDirection = 'GIVEN' | 'BORROWED';
export type LoanStatus = 'ACTIVE' | 'SETTLED';

export interface LoanRecord {
  id: string;
  ownerId: string;
  direction: LoanDirection;
  counterparty: string;
  principalAmount: number;
  remainingAmount: number;
  loanDate: string;
  dueDate: string;
  profitRatePct: number;
  status: LoanStatus;
  note: string;
}

export interface WealthSettings {
  id: string;
  ownerId: string;
  emergencyFundManual: number;
  emergencyTargetMonths: number;
  retirementFundManual: number;
  monthlySalary: number;
  monthlyExpenses: number;
  extraMonthlyInvestment: number;
  currentAge: number;
  retirementAge: number;
  expectedAnnualReturnPct: number;
  inflationPct: number;
  safeWithdrawalPct: number;
}

export interface FundTaxYearMilestone {
  taxYearLabel: string; // e.g. FY2027 (Jun 30, 2027)
  juneDate: string;
  julyReturnDate: string;
  yearsFromNow: number;
  projectedValue: number;
  projectedProfitSincePurchase: number;
  projectedAnnualGain: number;
  projectedUnits: number;
}

export interface FundTaxProjectionSummary {
  purchaseDate: string;
  daysHeld: number;
  annualReturnRatePct: number;
  investedAmount: number;
  currentValue: number;
  unrealizedProfit: number;
  unrealizedProfitPct: number;
  milestones: FundTaxYearMilestone[];
}

export interface SunburstStockNode {
  symbol: string;
  name: string;
  value: number;
  weightPct: number;
  changePct: number;
  pnlPct: number;
}

export interface SunburstSectorNode {
  sector: string;
  value: number;
  weightPct: number;
  changePct: number;
  color: string;
  stocks: SunburstStockNode[];
}

export interface FireProjectionRow {
  year: number;
  age: number;
  portfolioValue: number;
  realValue: number;
  totalContributions: number;
}

export interface FireProjectionResult {
  fireNumber: number;
  leanFireNumber: number;
  fatFireNumber: number;
  yearsToFire: number | null;
  fireAge: number | null;
  progressPct: number;
  monthlyPassiveIncomeAtFire: number;
  rows: FireProjectionRow[];
}

export interface RetirementProjectionResult {
  yearsToRetirement: number;
  projectedNominalCorpus: number;
  projectedInflationAdjustedCorpus: number;
  totalContributed: number;
  totalInvestmentGrowth: number;
  estimatedMonthlyPension: number;
  yearlyRows: { year: number; age: number; balance: number; realBalance: number }[];
}

export interface SalaryInvestmentPlan {
  monthlySalary: number;
  essentialsAmount: number;
  essentialsPct: number;
  emergencyContribution: number;
  emergencyPct: number;
  psxEquitiesContribution: number;
  psxEquitiesPct: number;
  retirementVpsContribution: number;
  retirementVpsPct: number;
  sadaqahOrGoalsContribution: number;
  sadaqahOrGoalsPct: number;
  totalMonthlyInvested: number;
  savingsRatePct: number;
  projected5YrCorpus: number;
  projected10YrCorpus: number;
  projected20YrCorpus: number;
}

export interface SalaryExpenseBudgetResult {
  monthlySalary: number;
  actualMonthlyExpenses: number;
  recommendedNeeds: number;
  recommendedWants: number;
  recommendedSavings: number;
  actualMonthlySurplus: number;
  actualSavingsRatePct: number;
  emergencyFundRequired: number;
  emergencyCoverageMonths: number;
  emergencyGapPkr: number;
  status: 'SURPLUS_HEALTHY' | 'TIGHT_BUDGET' | 'DEFICIT_ALERT';
}

export interface FullNetWorthSummary {
  psxTotalAllPortfolios: number;
  mutualFundsNonRetirement: number;
  retirementVpsTotal: number;
  manualRetirementTotal: number;
  totalRetirementWealth: number;
  liquidEmergencyFunds: number;
  manualEmergencyCash: number;
  totalEmergencyReserve: number;
  freeCashAllPortfolios: number;
  goldSilverTotal: number;
  bankCashTotal: number;
  nationalSavingsPrizeBondsTotal: number;
  realEstateOtherTotal: number;
  personalAssetsTotal: number;
  loansGivenActive: number;
  loansBorrowedActive: number;
  grossAssets: number;
  totalLiabilities: number;
  netWorth: number;
}

export interface FipiLipiGroupFlow {
  clientType: string;
  netMlnUsd: number;
  grossBuyMlnUsd: number;
  grossSellMlnUsd: number;
}

export interface CommodityRate {
  id: 'GOLD_24K_TOLA' | 'GOLD_22K_TOLA' | 'SILVER_TOLA' | 'BRENT_CRUDE' | 'PETROL_LITRE' | 'DIESEL_LITRE';
  label: string;
  unit: string;
  price: number;
  currency: 'PKR' | 'USD';
  changePct: number;
  sourceLabel: string;
}

export interface ForexCurrencyRate {
  code: string;
  name: string;
  buyPkr: number;
  sellPkr: number;
  changePct: number;
  isFeatured: boolean;
}

export interface PrizeBondDrawInfo {
  denomination: number;
  lastDrawDate: string;
  nextDrawDate: string;
  city: string;
  firstPrizePkr: number;
  winningNumberSample: string;
}

export interface MarketOverviewData {
  updatedAt: string;
  sourceStatus: 'LIVE_COMBINED' | 'REFERENCE_FEED';
  fearGreedScore: number;
  fearGreedLabel: 'Extreme Fear' | 'Fear' | 'Neutral' | 'Greed' | 'Extreme Greed';
  fearGreedDrivers: {
    momentumPct: number;
    breadthPct: number;
    volumeRatio: number;
  };
  fipiNetMlnUsd: number;
  lipiNetMlnUsd: number;
  fipiLipiGroups: FipiLipiGroupFlow[];
  commodities: CommodityRate[];
  forexRates: ForexCurrencyRate[];
  prizeBonds: PrizeBondDrawInfo[];
}


