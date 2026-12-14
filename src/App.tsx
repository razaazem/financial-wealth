import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowRight,
  BadgeDollarSign,
  BarChart3,
  Bell,
  Briefcase,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Coins,
  Download,
  Flame,
  FolderKanban,
  Fuel,
  Gauge,
  Globe2,
  Landmark,
  LayoutDashboard,
  Layers,
  Link2,
  Megaphone,
  RefreshCw,
  Scale,
  ShieldCheck,
  Ticket,
  TrendingUp,
  Upload,
  UserCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView, type DashboardNavigationTarget } from './components/OverviewView';
import { HoldingsView, type StockTradeSubmitPayload } from './components/HoldingsView';
import { Kmi30ScreenerView } from './components/Kmi30ScreenerView';
import { RebalanceView } from './components/RebalanceView';
import { FundsRetirementView } from './components/FundsRetirementView';
import { PersonalAssetsView } from './components/PersonalAssetsView';
import { MarketsHubView, type MarketsSection } from './components/MarketsHubView';
import { ToolsHubView } from './components/ToolsHubView';
import { DividendsAlertsView } from './components/DividendsAlertsView';
import { WealthCalculatorsView, type CalculatorTab } from './components/WealthCalculatorsView';
import {
  SnapshotImportModal,
  type SnapshotCommitPayload,
} from './components/SnapshotImportModal';
import { PortfolioManagerModal } from './components/PortfolioManagerModal';
import { LinkAccountModal } from './components/LinkAccountModal';
import {
  DEFAULT_PORTFOLIO_ID,
  DEFAULT_PSX_INDICES,
  KMI30_UNIVERSE,
  MUFAP_REFERENCE_FUNDS,
} from './data/kmi30Universe';
import {
  calculatePortfolioSummary,
  computeShariahCategoryBreakdown,
  detectPendingDividendsForHoldings,
  evaluateAlerts,
  executeStockTrade,
  filterPortfolioRecords,
  formatPkr,
  revalueFundsWithMufapNavs,
  summarizeAllPortfolios,
} from './utils/portfolioMath';
import { resolveImportedHoldingsMerge } from './utils/fileImportParsers';
import { downloadPortfolioExcel } from './utils/excelExport';
import {
  createRecordId,
  deleteCloudAlert,
  deleteCloudAsset,
  deleteCloudDividend,
  deleteCloudFund,
  deleteCloudHolding,
  deleteCloudLoan,
  deleteCloudPortfolioCascade,
  deleteCloudTrade,
  ensureDefaultCloudPortfolio,
  ensureUserProfile,
  fetchCloudPortfolio,
  loadDismissedDividendKeys,
  loadLocalPortfolio,
  recordCloudTrade,
  saveDismissedDividendKeys,
  saveLocalPortfolio,
  seedSamplePortfolioToCloud,
  subscribeCloudPortfolio,
  syncLocalPortfolioToCloud,
  updateCloudUserSettings,
  upsertCloudAlert,
  upsertCloudAsset,
  upsertCloudDividend,
  upsertCloudFund,
  upsertCloudHolding,
  upsertCloudLoan,
  upsertCloudPortfolio,
  upsertCloudWealthSettings,
} from './services/portfolioStore';
import type {
  DividendAnnouncement,
  DividendRecord,
  FundAccount,
  Kmi30Stock,
  LoanRecord,
  MarketOverviewData,
  MarketSyncStatus,
  MufapFundNav,
  PersonalAsset,
  PortfolioAccount,
  PortfolioStrategyType,
  PriceAlert,
  PsxCorporateAnnouncement,
  PsxHolding,
  TaxFilerStatus,
  TradeTransaction,
  WealthSettings,
} from './types/portfolio';

type NavTab = 'overview' | 'portfolio' | 'screener' | 'rebalance' | 'markets' | 'tools';
type PortfolioSubTab = 'holdings' | 'funds' | 'assets' | 'wealth_loans';
type ToolsSubTab = 'calculators' | 'dividends' | 'planners';
type ToolsFlyoutCategory = 'GENERAL' | 'STOCKS' | 'FOREX' | 'CRYPTO' | 'ECONOMY';

const TOOLS_FLYOUT_SECTIONS: Record<
  ToolsFlyoutCategory,
  {
    heading: string;
    groups: Array<{
      groupTitle?: string;
      links: Array<{ toolId: string; label: string; subtitle?: string }>;
    }>;
  }
> = {
  GENERAL: {
    heading: 'General',
    groups: [
      {
        links: [
          { toolId: 'salary_tax', label: 'Salary Tax Calculator' },
          { toolId: 'zakat', label: 'Zakat Calculator' },
          { toolId: 'home_finance', label: 'Apna Ghar Calculator', subtitle: 'Home financing installment estimate' },
          { toolId: 'micro_finance', label: 'Micro Finance Loan Calculator' },
        ],
      },
      {
        groupTitle: 'Investing & Planning',
        links: [
          { toolId: 'cagr', label: 'CAGR Calculator', subtitle: 'Compound annual growth rate' },
          { toolId: 'sip', label: 'SIP Calculator', subtitle: 'Returns on monthly investing' },
          { toolId: 'depreciation', label: 'Depreciation Calculator' },
          { toolId: 'pkr_converter', label: 'X-Rate Calculator', subtitle: 'Currency exchange conversion' },
          { toolId: 'fire_number', label: 'FIRE & Retirement Planner', subtitle: 'Corpus projection & safe withdrawal' },
        ],
      },
    ],
  },
  STOCKS: {
    heading: 'Stocks & PSX Equity',
    groups: [
      {
        links: [
          { toolId: 'brokerage', label: 'PSX Brokerage & CDC Calculator', subtitle: 'Commission, CDC & SST breakdown' },
          { toolId: 'avg_price', label: 'Average Buy Price', subtitle: 'Multi-lot weighted entry cost' },
          { toolId: 'cgt_tax', label: 'PSX Capital Gains Tax (CGT)', subtitle: 'Filer vs Non-Filer tax estimate' },
          { toolId: 'dividend_income', label: 'Dividend Income & Tax Calculator', subtitle: 'Gross vs Net WHT dividend payout' },
        ],
      },
      {
        groupTitle: 'Valuation & Technicals',
        links: [
          { toolId: 'intrinsic_value', label: 'DCF Intrinsic Value', subtitle: 'Fair value from live EPS & growth' },
          { toolId: 'graham_number', label: 'Graham Number', subtitle: 'Defensive PSX value screen' },
          { toolId: 'shariah_check', label: 'Shariah KMI 4-Rule Audit', subtitle: 'Debt, non-compliant income & purification' },
          { toolId: 'pivot_points', label: 'Pivot Points & Fibonacci', subtitle: 'Support & resistance zones' },
        ],
      },
    ],
  },
  FOREX: {
    heading: 'Forex & Commodities',
    groups: [
      {
        links: [
          { toolId: 'pkr_converter', label: 'Live PKR Currency Converter', subtitle: 'USD, SAR, AED, GBP, EUR, CAD open market' },
          { toolId: 'gold_price', label: 'Gold & Silver Rate Calculator', subtitle: '24K, 22K, 21K, 18K live Sarafa valuation' },
          { toolId: 'tola_gram', label: 'Tola to Gram Weight Converter', subtitle: 'Convert Tola, Masha & Grams cleanly' },
        ],
      },
    ],
  },
  CRYPTO: {
    heading: 'Digital Assets & Risk',
    groups: [
      {
        links: [
          { toolId: 'position_size', label: 'Position Sizing Calculator', subtitle: 'Fixed % portfolio risk allocation' },
          { toolId: 'risk_reward', label: 'Risk / Reward Ratio', subtitle: 'Stop-loss to take-profit ratio' },
          { toolId: 'compound_interest', label: 'Compound Growth Simulator', subtitle: 'Monthly compounding projection' },
        ],
      },
    ],
  },
  ECONOMY: {
    heading: 'Pakistan Economy & Savings',
    groups: [
      {
        links: [
          { toolId: 'national_savings', label: 'National Savings (CDNS) Profit', subtitle: 'Behbood, Defence & Regular Income' },
          { toolId: 'tbills', label: 'Pakistan T-Bills Yield Calculator', subtitle: '3M, 6M & 12M auction yield estimate' },
          { toolId: 'pib_bonds', label: 'PIB Bonds Income Calculator' },
          { toolId: 'inflation', label: 'PKR Inflation Purchasing Power', subtitle: 'Real inflation-adjusted erosion' },
          { toolId: 'vps_pension', label: 'VPS Section 63 Tax Credit', subtitle: 'Instant income tax refund savings' },
        ],
      },
    ],
  },
};

function AppShell() {
  const initialLocal = useMemo(() => loadLocalPortfolio(), []);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [portfolioSubTab, setPortfolioSubTab] = useState<PortfolioSubTab>('holdings');
  const [toolsSubTab, setToolsSubTab] = useState<ToolsSubTab>('calculators');
  const [preferredCalcTab, setPreferredCalcTab] = useState<CalculatorTab>('FIRE');
  const [preferredMarketsSection, setPreferredMarketsSection] =
    useState<MarketsSection>('STOCKS');
  const [preferredToolId, setPreferredToolId] = useState<string>('salary_tax');

  const [snapModalOpen, setSnapModalOpen] = useState(false);
  const [portfolioManagerOpen, setPortfolioManagerOpen] = useState(false);
  const [linkAccountOpen, setLinkAccountOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [portfolioMenuOpen, setPortfolioMenuOpen] = useState(false);
  const [marketsMenuOpen, setMarketsMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [toolsFlyoutCategory, setToolsFlyoutCategory] =
    useState<ToolsFlyoutCategory>('GENERAL');

  const workspaceMenuRef = useRef<HTMLDivElement | null>(null);
  const topNavMenuRef = useRef<HTMLDivElement | null>(null);

  // Auth & Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Market State
  const [kmi30Universe, setKmi30Universe] = useState<Kmi30Stock[]>(KMI30_UNIVERSE);
  const [mufapNavs, setMufapNavs] = useState<MufapFundNav[]>(MUFAP_REFERENCE_FUNDS);
  const [dividendAnnouncements, setDividendAnnouncements] = useState<DividendAnnouncement[]>([]);
  const [agmNotices, setAgmNotices] = useState<PsxCorporateAnnouncement[]>([]);
  const [marketOverview, setMarketOverview] = useState<MarketOverviewData | null>(null);
  const [marketStatus, setMarketStatus] = useState<MarketSyncStatus>({
    psxSource: 'REFERENCE_SNAPSHOT',
    mufapSource: 'REFERENCE_SNAPSHOT',
    lastSyncedAt: new Date().toISOString(),
    kmi30IndexPoints: 251583.33,
    kmi30ChangePct: 0.84,
    kse100IndexPoints: 152840.0,
    kse100ChangePct: 0.62,
    indices: DEFAULT_PSX_INDICES,
  });
  const [syncingMarket, setSyncingMarket] = useState(false);

  // Multi-Portfolio & Multi-Asset State
  const [taxFilerStatus, setTaxFilerStatus] = useState<TaxFilerStatus>(initialLocal.taxFilerStatus);
  const [minStockTarget, setMinStockTarget] = useState(initialLocal.minStockTarget);
  const [maxStockCap, setMaxStockCap] = useState(initialLocal.maxStockCap);
  const [portfolios, setPortfolios] = useState<PortfolioAccount[]>(initialLocal.portfolios);
  const [activePortfolioId, setActivePortfolioId] = useState<string>(initialLocal.activePortfolioId);
  const [holdings, setHoldings] = useState<PsxHolding[]>(initialLocal.holdings);
  const [funds, setFunds] = useState<FundAccount[]>(initialLocal.funds);
  const [dividends, setDividends] = useState<DividendRecord[]>(initialLocal.dividends);
  const [alerts, setAlerts] = useState<PriceAlert[]>(initialLocal.alerts);
  const [trades, setTrades] = useState<TradeTransaction[]>(initialLocal.trades);
  const [loans, setLoans] = useState<LoanRecord[]>(initialLocal.loans);
  const [personalAssets, setPersonalAssets] = useState<PersonalAsset[]>(
    initialLocal.personalAssets ?? [],
  );
  const [wealthSettings, setWealthSettings] = useState<WealthSettings>(
    initialLocal.wealthSettings,
  );
  const [dismissedDividendKeys, setDismissedDividendKeys] = useState<Set<string>>(() =>
    loadDismissedDividendKeys(),
  );

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const revaluedNavKeysRef = useRef<Set<string>>(new Set());
  const stagedDivKeysRef = useRef<Set<string>>(new Set());
  const manualNavOverrideIdsRef = useRef<Set<string>>(new Set());

  const goldTola24kPkr =
    marketOverview?.commodities.find((c) => c.id === 'GOLD_24K_TOLA')?.price ?? 288400;
  const silverTolaPkr =
    marketOverview?.commodities.find((c) => c.id === 'SILVER_TOLA')?.price ?? 3390;

  const universeMap = useMemo(
    () => Object.fromEntries(kmi30Universe.map((s) => [s.symbol, s])),
    [kmi30Universe],
  );

  // Persist local state when signed out
  useEffect(() => {
    if (!user) {
      saveLocalPortfolio({
        taxFilerStatus,
        minStockTarget,
        maxStockCap,
        portfolios,
        activePortfolioId,
        holdings,
        funds,
        dividends,
        alerts,
        trades,
        loans,
        personalAssets,
        wealthSettings,
      });
    }
  }, [
    user,
    taxFilerStatus,
    minStockTarget,
    maxStockCap,
    portfolios,
    activePortfolioId,
    holdings,
    funds,
    dividends,
    alerts,
    trades,
    loans,
    personalAssets,
    wealthSettings,
  ]);

  // Real-Time Auth listener & Firestore onSnapshot subscription for every Google user
  useEffect(() => {
    let active = true;
    let unsubscribeCloud: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      if (unsubscribeCloud) {
        unsubscribeCloud();
        unsubscribeCloud = null;
      }
      stagedDivKeysRef.current.clear();
      revaluedNavKeysRef.current.clear();
      manualNavOverrideIdsRef.current.clear();

      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        setCloudLoading(true);
        setAuthError(null);
        try {
          const profile = await ensureUserProfile(nextUser);
          await ensureDefaultCloudPortfolio(nextUser.uid);
          if (!active || auth.currentUser?.uid !== nextUser.uid) return;

          setTaxFilerStatus(profile.taxFilerStatus);
          setMinStockTarget(profile.minStockTarget);
          setMaxStockCap(profile.maxStockCap);

          unsubscribeCloud = subscribeCloudPortfolio(
            nextUser.uid,
            (cloudData) => {
              if (!active) return;
              setPortfolios(cloudData.portfolios);
              setActivePortfolioId((prev) =>
                cloudData.portfolios.some((p) => p.id === prev)
                  ? prev
                  : cloudData.portfolios[0]?.id ?? DEFAULT_PORTFOLIO_ID,
              );
              setHoldings(cloudData.holdings);
              setFunds(cloudData.funds);
              setDividends(cloudData.dividends);
              setAlerts(cloudData.alerts);
              setTrades(cloudData.trades);
              setLoans(cloudData.loans);
              setPersonalAssets(cloudData.personalAssets);
              setWealthSettings(cloudData.wealthSettings);
              setCloudLoading(false);
            },
            (errMsg) => {
              if (!active) return;
              setAuthError(errMsg);
              setCloudLoading(false);
            },
          );
        } catch (err) {
          if (!active) return;
          setAuthError(err instanceof Error ? err.message : 'Unable to connect Google Cloud sync.');
          setCloudLoading(false);
        }
      } else {
        const local = loadLocalPortfolio();
        setTaxFilerStatus(local.taxFilerStatus);
        setMinStockTarget(local.minStockTarget);
        setMaxStockCap(local.maxStockCap);
        setPortfolios(local.portfolios);
        setActivePortfolioId(local.activePortfolioId);
        setHoldings(local.holdings);
        setFunds(local.funds);
        setDividends(local.dividends);
        setAlerts(local.alerts);
        setTrades(local.trades);
        setLoans(local.loans);
        setPersonalAssets(local.personalAssets ?? []);
        setWealthSettings(local.wealthSettings);
        setCloudLoading(false);
      }
    });

    return () => {
      active = false;
      if (unsubscribeCloud) unsubscribeCloud();
      unsubAuth();
    };
  }, []);

  const syncMarketData = useCallback(async (force = false) => {
    setSyncingMarket(true);
    try {
      const qs = force ? '?force=1' : '';
      const [marketRes, overviewRes] = await Promise.all([
        fetch(`/api/market/sync${qs}`),
        fetch(`/api/markets/overview${qs}`).catch(() => null),
      ]);
      if (!marketRes.ok) throw new Error('Market sync unavailable');
      const data = (await marketRes.json()) as {
        stocks: Kmi30Stock[];
        mufapFunds: MufapFundNav[];
        dividendAnnouncements?: DividendAnnouncement[];
        agmNotices?: PsxCorporateAnnouncement[];
        status: MarketSyncStatus;
      };
      if (Array.isArray(data.stocks) && data.stocks.length > 0) {
        setKmi30Universe(data.stocks);
      }
      if (Array.isArray(data.mufapFunds) && data.mufapFunds.length > 0) {
        setMufapNavs(data.mufapFunds);
      }
      if (Array.isArray(data.dividendAnnouncements)) {
        setDividendAnnouncements(data.dividendAnnouncements);
      }
      if (Array.isArray(data.agmNotices)) {
        setAgmNotices(data.agmNotices);
      }
      if (data.status) {
        setMarketStatus(data.status);
      }

      if (overviewRes && overviewRes.ok) {
        const overviewJson = (await overviewRes.json()) as MarketOverviewData;
        if (overviewJson && Array.isArray(overviewJson.forexRates)) {
          setMarketOverview(overviewJson);
        }
      }
    } catch {
      // Keep existing market quotes gracefully
    } finally {
      setSyncingMarket(false);
    }
  }, []);

  useEffect(() => {
    syncMarketData(false);
  }, [syncMarketData]);

  useEffect(() => {
    if (!workspaceMenuOpen && !portfolioMenuOpen && !marketsMenuOpen && !toolsMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node;
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(target)) {
        setWorkspaceMenuOpen(false);
      }
      if (topNavMenuRef.current && !topNavMenuRef.current.contains(target)) {
        setPortfolioMenuOpen(false);
        setMarketsMenuOpen(false);
        setToolsMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setWorkspaceMenuOpen(false);
        setPortfolioMenuOpen(false);
        setMarketsMenuOpen(false);
        setToolsMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [workspaceMenuOpen, portfolioMenuOpen, marketsMenuOpen, toolsMenuOpen]);

  const lookupPsxSymbol = useCallback(async (rawSymbol: string): Promise<Kmi30Stock | null> => {
    const clean = rawSymbol.trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,12}$/.test(clean)) return null;
    try {
      const res = await fetch(`/api/market/quote/${encodeURIComponent(clean)}`);
      if (!res.ok) return null;
      const data = (await res.json()) as { stock?: Kmi30Stock };
      if (!data.stock) return null;
      const liveStock = data.stock;
      setKmi30Universe((prev) => {
        const idx = prev.findIndex((s) => s.symbol === liveStock.symbol);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = liveStock;
          return next;
        }
        return [liveStock, ...prev];
      });
      return liveStock;
    } catch {
      return null;
    }
  }, []);

  // Automatic Mutual Fund & Pension (VPS) NAV revaluation
  useEffect(() => {
    if (cloudLoading || funds.length === 0 || mufapNavs.length === 0) return;
    const eligibleFunds = funds.filter((f) => !manualNavOverrideIdsRef.current.has(f.id));
    if (eligibleFunds.length === 0) return;
    const { nextFunds: revaluedSubset, updatedFunds } = revalueFundsWithMufapNavs(
      eligibleFunds,
      mufapNavs,
    );
    if (updatedFunds.length === 0) return;

    const revaluedById = new Map(revaluedSubset.map((f) => [f.id, f]));
    setFunds((prev) => prev.map((f) => revaluedById.get(f.id) ?? f));
    if (user) {
      for (const updated of updatedFunds) {
        const key = `${user.uid}:${updated.id}:${updated.nav}`;
        if (!revaluedNavKeysRef.current.has(key)) {
          revaluedNavKeysRef.current.add(key);
          void upsertCloudFund(user.uid, updated, false).catch(() => {});
        }
      }
    }
  }, [funds, mufapNavs, user, cloudLoading]);

  // Auto-detect PSX dividend announcements for active holdings (stays PENDING_CONFIRMATION)
  useEffect(() => {
    if (cloudLoading || holdings.length === 0 || dividendAnnouncements.length === 0) return;

    const ownerId = user?.uid ?? 'demo';
    const newlyDetected: DividendRecord[] = [];
    for (const portfolio of portfolios) {
      const candidateList = detectPendingDividendsForHoldings({
        holdings,
        dividends: [...dividends, ...newlyDetected],
        announcements: dividendAnnouncements,
        taxFilerStatus,
        ownerId,
        portfolioId: portfolio.id,
        dismissedKeys: dismissedDividendKeys,
        generateId: createRecordId,
      });
      for (const item of candidateList) {
        const dedupeKey = `${ownerId}:${item.portfolioId}:${item.symbol}:${item.exDate}`;
        if (!stagedDivKeysRef.current.has(dedupeKey)) {
          stagedDivKeysRef.current.add(dedupeKey);
          newlyDetected.push(item);
        }
      }
    }

    if (newlyDetected.length > 0) {
      setDividends((prev) => [...newlyDetected, ...prev]);
      if (user) {
        for (const record of newlyDetected) {
          void upsertCloudDividend(user.uid, record, true).catch(() => {});
        }
      }
    }
  }, [
    holdings,
    portfolios,
    dividends,
    dividendAnnouncements,
    taxFilerStatus,
    dismissedDividendKeys,
    user,
    cloudLoading,
  ]);

  const activePortfolio = useMemo(
    () => portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0],
    [portfolios, activePortfolioId],
  );
  const currentPortfolioId = activePortfolio?.id ?? DEFAULT_PORTFOLIO_ID;

  // Scope records to the active portfolio
  const activeHoldings = useMemo(
    () => filterPortfolioRecords(holdings, currentPortfolioId),
    [holdings, currentPortfolioId],
  );
  const activeFunds = useMemo(
    () => filterPortfolioRecords(funds, currentPortfolioId),
    [funds, currentPortfolioId],
  );
  const activeDividends = useMemo(
    () => filterPortfolioRecords(dividends, currentPortfolioId),
    [dividends, currentPortfolioId],
  );
  const activeAlerts = useMemo(
    () => filterPortfolioRecords(alerts, currentPortfolioId),
    [alerts, currentPortfolioId],
  );
  const activeTrades = useMemo(
    () => filterPortfolioRecords(trades, currentPortfolioId),
    [trades, currentPortfolioId],
  );

  const portfolioMetrics = useMemo(
    () => summarizeAllPortfolios(portfolios, holdings, funds, universeMap),
    [portfolios, holdings, funds, universeMap],
  );

  // Derived analytics for active portfolio
  const summary = useMemo(
    () =>
      calculatePortfolioSummary(
        activeHoldings,
        activeFunds,
        activeDividends,
        universeMap,
        taxFilerStatus,
        minStockTarget,
        maxStockCap,
        activePortfolio?.freeCash ?? 0,
      ),
    [
      activeHoldings,
      activeFunds,
      activeDividends,
      universeMap,
      taxFilerStatus,
      minStockTarget,
      maxStockCap,
      activePortfolio?.freeCash,
    ],
  );

  const shariahBreakdown = useMemo(
    () => computeShariahCategoryBreakdown(activeHoldings, universeMap),
    [activeHoldings, universeMap],
  );

  const evaluatedAlerts = useMemo(
    () => evaluateAlerts(activeAlerts, activeHoldings, universeMap),
    [activeAlerts, activeHoldings, universeMap],
  );

  const realizedPnl = useMemo(
    () =>
      activeTrades
        .filter((t) => t.side === 'SELL')
        .reduce((sum, t) => sum + t.realizedPnl, 0),
    [activeTrades],
  );

  const triggeredCount = evaluatedAlerts.filter((e) => e.triggered).length;
  const pendingDividendCount = activeDividends.filter(
    (d) => d.status === 'PENDING_CONFIRMATION',
  ).length;
  const dividendsBadgeCount = triggeredCount + pendingDividendCount;

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }

  // Portfolio Account Mutations
  async function handleCreatePortfolio(
    name: string,
    description: string,
    strategyType: PortfolioStrategyType,
    freeCash: number,
  ) {
    const newPortfolio: PortfolioAccount = {
      id: createRecordId('pf'),
      ownerId: user?.uid ?? 'demo',
      name: name.trim().slice(0, 80),
      description: description.trim().slice(0, 200),
      strategyType,
      freeCash: Math.max(0, Number(freeCash) || 0),
      createdAt: new Date().toISOString(),
    };
    if (user) await upsertCloudPortfolio(user.uid, newPortfolio, true);
    setPortfolios((prev) => [...prev, newPortfolio]);
    setActivePortfolioId(newPortfolio.id);
    showToast(`Created and switched to "${newPortfolio.name}".`);
  }

  async function handleRenamePortfolio(
    portfolio: PortfolioAccount,
    nextName: string,
    nextDescription: string,
    nextStrategyType: PortfolioStrategyType,
    nextFreeCash: number,
  ) {
    const updated: PortfolioAccount = {
      ...portfolio,
      name: nextName.trim().slice(0, 80),
      description: nextDescription.trim().slice(0, 200),
      strategyType: nextStrategyType,
      freeCash: Math.max(0, Number(nextFreeCash) || 0),
    };
    if (user) await upsertCloudPortfolio(user.uid, updated, false);
    setPortfolios((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`Updated "${updated.name}" settings.`);
  }

  async function handleDeletePortfolio(portfolioId: string) {
    if (portfolios.length <= 1) {
      throw new Error('Create another portfolio before deleting your only remaining portfolio.');
    }

    const target = portfolios.find((p) => p.id === portfolioId);
    const matchesPortfolio = <T extends { portfolioId?: string }>(item: T) =>
      (item.portfolioId || DEFAULT_PORTFOLIO_ID) === portfolioId;

    const holdingIds = holdings.filter(matchesPortfolio).map((h) => h.id);
    const fundIds = funds.filter(matchesPortfolio).map((f) => f.id);
    const dividendIds = dividends.filter(matchesPortfolio).map((d) => d.id);
    const alertIds = alerts.filter(matchesPortfolio).map((a) => a.id);
    const tradeIds = trades.filter(matchesPortfolio).map((t) => t.id);

    if (user) {
      await deleteCloudPortfolioCascade(user.uid, portfolioId, {
        holdingIds,
        fundIds,
        dividendIds,
        alertIds,
        tradeIds,
      });
    }

    const remaining = portfolios.filter((p) => p.id !== portfolioId);
    setPortfolios(remaining);
    setHoldings((prev) => prev.filter((item) => !matchesPortfolio(item)));
    setFunds((prev) => prev.filter((item) => !matchesPortfolio(item)));
    setDividends((prev) => prev.filter((item) => !matchesPortfolio(item)));
    setAlerts((prev) => prev.filter((item) => !matchesPortfolio(item)));
    setTrades((prev) => prev.filter((item) => !matchesPortfolio(item)));

    if (currentPortfolioId === portfolioId && remaining[0]) {
      setActivePortfolioId(remaining[0].id);
    }
    showToast(`Deleted portfolio "${target?.name ?? portfolioId}".`);
  }

  // Equity Buy/Sell & Holding Mutations
  async function handleExecuteStockTrade(
    payload: StockTradeSubmitPayload,
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanSymbol = payload.symbol.trim().toUpperCase();
    const quote = universeMap[cleanSymbol];
    const result = executeStockTrade({
      holdings,
      portfolioId: currentPortfolioId,
      ownerId: user?.uid ?? 'demo',
      symbol: cleanSymbol,
      side: payload.side,
      shares: payload.shares,
      price: payload.price,
      name: quote?.name ?? cleanSymbol,
      sector: quote?.sector ?? 'PSX Equity',
      shariahCategory: quote?.shariahCategory ?? payload.shariahCategory ?? 'Other Shariah',
      isKmi30: Boolean(quote),
      currentPrice: quote?.price ?? payload.price,
      source: 'MANUAL',
      tradeDate: payload.tradeDate,
      note: payload.note,
      generateId: createRecordId,
    });

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    if (user) {
      if (result.action === 'CREATED' && result.holdingAffected) {
        await upsertCloudHolding(user.uid, result.holdingAffected, true);
      } else if (result.action === 'UPDATED' && result.holdingAffected) {
        await upsertCloudHolding(user.uid, result.holdingAffected, false);
      } else if (result.action === 'DELETED' && result.deletedHoldingId) {
        await deleteCloudHolding(user.uid, result.deletedHoldingId);
      }
      await recordCloudTrade(user.uid, result.transaction);
    }

    setHoldings(result.nextHoldings);
    setTrades((prev) => [result.transaction, ...prev]);

    if (payload.side === 'BUY') {
      showToast(
        `Purchased ${payload.shares.toLocaleString()} ${cleanSymbol} @ PKR ${payload.price.toFixed(2)}.`,
      );
    } else {
      const pnlSign = result.transaction.realizedPnl >= 0 ? '+' : '';
      showToast(
        `Sold ${payload.shares.toLocaleString()} ${cleanSymbol} @ PKR ${payload.price.toFixed(2)} (Realized ${pnlSign}${formatPkr(result.transaction.realizedPnl)}).`,
      );
    }

    return { ok: true };
  }

  async function handleUpdateHolding(updated: PsxHolding) {
    const withPortfolio: PsxHolding = {
      ...updated,
      portfolioId: updated.portfolioId || currentPortfolioId,
    };
    if (user) await upsertCloudHolding(user.uid, withPortfolio, false);
    setHoldings((prev) => prev.map((h) => (h.id === withPortfolio.id ? withPortfolio : h)));
    showToast(`Saved ${withPortfolio.symbol} changes.`);
  }

  async function handleDeleteHolding(id: string) {
    const target = holdings.find((h) => h.id === id);
    if (user) await deleteCloudHolding(user.uid, id);
    setHoldings((prev) => prev.filter((h) => h.id !== id));
    showToast(`Deleted ${target?.symbol ?? 'stock'} share holding.`);
  }

  async function handleDeleteTrade(id: string) {
    if (user) await deleteCloudTrade(user.uid, id);
    setTrades((prev) => prev.filter((t) => t.id !== id));
    showToast('Removed trade log entry.');
  }

  async function handleAddFund(draft: Omit<FundAccount, 'id' | 'ownerId'>) {
    const newFund: FundAccount = {
      ...draft,
      portfolioId: draft.portfolioId || currentPortfolioId,
      id: createRecordId(`fund_${draft.provider}`),
      ownerId: user?.uid ?? 'demo',
    };
    if (user) await upsertCloudFund(user.uid, newFund, true);
    setFunds((prev) => [...prev, newFund]);
    showToast(`Added ${newFund.fundName}.`);
  }

  async function handleUpdateFund(updated: FundAccount, preserveManualNav = false) {
    const withPortfolio: FundAccount = {
      ...updated,
      portfolioId: updated.portfolioId || currentPortfolioId,
    };
    if (preserveManualNav) {
      manualNavOverrideIdsRef.current.add(withPortfolio.id);
    } else {
      manualNavOverrideIdsRef.current.delete(withPortfolio.id);
    }
    if (user) await upsertCloudFund(user.uid, withPortfolio, false);
    setFunds((prev) => prev.map((f) => (f.id === withPortfolio.id ? withPortfolio : f)));
    showToast(`Saved ${withPortfolio.fundName} changes.`);
  }

  async function handleDeleteFund(id: string) {
    if (user) await deleteCloudFund(user.uid, id);
    manualNavOverrideIdsRef.current.delete(id);
    setFunds((prev) => prev.filter((f) => f.id !== id));
    showToast('Removed mutual fund / VPS account.');
  }

  async function handleAddDividend(draft: Omit<DividendRecord, 'id' | 'ownerId'>) {
    const record: DividendRecord = {
      ...draft,
      portfolioId: draft.portfolioId || currentPortfolioId,
      id: createRecordId(`div_${draft.symbol}`),
      ownerId: user?.uid ?? 'demo',
    };
    if (user) await upsertCloudDividend(user.uid, record, true);
    setDividends((prev) => [record, ...prev]);
    showToast(`Logged ${record.symbol} dividend.`);
  }

  async function handleMarkDividendReceived(record: DividendRecord) {
    const updated: DividendRecord = {
      ...record,
      portfolioId: record.portfolioId || currentPortfolioId,
      status: 'RECEIVED',
    };
    if (user) await upsertCloudDividend(user.uid, updated, false);
    setDividends((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }

  async function handleConfirmDividend(
    record: DividendRecord,
    nextStatus: 'UPCOMING' | 'RECEIVED',
  ) {
    const updated: DividendRecord = {
      ...record,
      portfolioId: record.portfolioId || currentPortfolioId,
      status: nextStatus,
    };
    if (user) await upsertCloudDividend(user.uid, updated, false);
    setDividends((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    showToast(
      `Confirmed ${record.symbol} dividend as ${nextStatus === 'RECEIVED' ? 'Received' : 'Upcoming'} (${formatPkr(record.netAmount)} net).`,
    );
  }

  async function handleDismissPendingDividend(record: DividendRecord) {
    const pid = record.portfolioId || currentPortfolioId;
    const dismissKey = `${pid}:${record.symbol.toUpperCase()}:${record.exDate}`;
    const nextKeys = new Set(dismissedDividendKeys);
    nextKeys.add(dismissKey);
    setDismissedDividendKeys(nextKeys);
    saveDismissedDividendKeys(nextKeys);

    if (user) await deleteCloudDividend(user.uid, record.id);
    setDividends((prev) => prev.filter((d) => d.id !== record.id));
    showToast(`Dismissed auto-detected ${record.symbol} dividend.`);
  }

  async function handleConfirmAllPendingDividends(nextStatus: 'UPCOMING' | 'RECEIVED') {
    const pending = activeDividends.filter((d) => d.status === 'PENDING_CONFIRMATION');
    if (pending.length === 0) return;
    const pendingIds = new Set(pending.map((p) => p.id));

    for (const item of pending) {
      const updated: DividendRecord = {
        ...item,
        portfolioId: item.portfolioId || currentPortfolioId,
        status: nextStatus,
      };
      if (user) await upsertCloudDividend(user.uid, updated, false);
    }

    setDividends((prev) =>
      prev.map((d) =>
        pendingIds.has(d.id)
          ? { ...d, portfolioId: d.portfolioId || currentPortfolioId, status: nextStatus }
          : d,
      ),
    );
    showToast(
      `Confirmed ${pending.length} PSX dividend${pending.length === 1 ? '' : 's'} as ${
        nextStatus === 'RECEIVED' ? 'Received' : 'Upcoming'
      }.`,
    );
  }

  async function handleDeleteDividend(id: string) {
    if (user) await deleteCloudDividend(user.uid, id);
    setDividends((prev) => prev.filter((d) => d.id !== id));
  }

  async function handleAddAlert(draft: Omit<PriceAlert, 'id' | 'ownerId'>) {
    const newAlert: PriceAlert = {
      ...draft,
      portfolioId: draft.portfolioId || currentPortfolioId,
      id: createRecordId(`alt_${draft.symbol}`),
      ownerId: user?.uid ?? 'demo',
    };
    if (user) await upsertCloudAlert(user.uid, newAlert, true);
    setAlerts((prev) => [newAlert, ...prev]);
    showToast(`Alert created for ${newAlert.symbol}.`);
  }

  async function handleToggleAlert(alert: PriceAlert) {
    const updated: PriceAlert = {
      ...alert,
      portfolioId: alert.portfolioId || currentPortfolioId,
      isActive: !alert.isActive,
    };
    if (user) await upsertCloudAlert(user.uid, updated, false);
    setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  }

  async function handleDeleteAlert(id: string) {
    if (user) await deleteCloudAlert(user.uid, id);
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }

  async function handleChangeFilerStatus(status: TaxFilerStatus) {
    setTaxFilerStatus(status);
    if (user) {
      await updateCloudUserSettings(user.uid, {
        displayName: user.displayName || 'Investor',
        taxFilerStatus: status,
        minStockTarget,
        maxStockCap,
      });
    }
  }

  async function handleCommitSnapshotImport(payload: SnapshotCommitPayload) {
    const { holdingItems, funds: importedFunds, personalAssets: importedAssets, source } = payload;

    const existingIds = new Set(holdings.map((h) => h.id));
    const mergeResult = resolveImportedHoldingsMerge({
      existingHoldings: holdings,
      items: holdingItems,
      portfolioId: currentPortfolioId,
      ownerId: user?.uid ?? 'demo',
      universeMap,
      source,
      generateId: createRecordId,
    });

    if (mergeResult.upsertedHoldings.length > 0) {
      if (user) {
        for (const h of mergeResult.upsertedHoldings) {
          await upsertCloudHolding(user.uid, h, !existingIds.has(h.id));
        }
      }
      setHoldings((prev) => {
        const upsertedById = new Map(mergeResult.upsertedHoldings.map((u) => [u.id, u]));
        const next = prev.map((existing) => upsertedById.get(existing.id) ?? existing);
        for (const u of mergeResult.upsertedHoldings) {
          if (!existingIds.has(u.id)) {
            next.push(u);
          }
        }
        return next;
      });
    }

    for (const f of importedFunds) {
      await handleAddFund({
        provider: f.provider,
        fundName: f.fundName,
        accountType: f.accountType,
        riskProfile: f.riskProfile,
        units: f.units,
        nav: f.nav,
        investedAmount: f.investedAmount,
        currentValue: f.currentValue,
        purchaseDate: f.purchaseDate,
        lastUpdatedSource: 'SNAP_UPLOAD',
      });
    }

    for (const assetDraft of importedAssets) {
      const nextAsset: PersonalAsset = {
        id: createRecordId('ast'),
        ownerId: user?.uid ?? 'demo',
        category: assetDraft.category,
        name: assetDraft.name,
        quantity: assetDraft.quantity,
        unitLabel: assetDraft.unitLabel,
        unitPricePkr: assetDraft.unitPricePkr,
        currentValue: assetDraft.currentValue,
        investedAmount: assetDraft.investedAmount,
        institutionOrLocation: assetDraft.institutionOrLocation ?? '',
        purchaseDate: new Date().toISOString().slice(0, 10),
        autoSyncMarket: assetDraft.category === 'GOLD_SILVER',
        note: 'Imported via File / Snapshot Analyzer',
      };
      await handleUpsertAsset(nextAsset, true);
    }

    const parts: string[] = [];
    if (mergeResult.createdCount > 0) parts.push(`${mergeResult.createdCount} new stocks`);
    if (mergeResult.syncedTotalCount > 0) parts.push(`${mergeResult.syncedTotalCount} total snapshots synced`);
    if (mergeResult.addedSharesCount > 0) parts.push(`${mergeResult.addedSharesCount} new purchases added`);
    if (mergeResult.skippedCount > 0) parts.push(`${mergeResult.skippedCount} skipped`);
    if (importedFunds.length > 0) parts.push(`${importedFunds.length} funds`);
    if (importedAssets.length > 0) parts.push(`${importedAssets.length} personal assets`);
    showToast(`Import completed: ${parts.join(', ') || 'No new items changed'}.`);
  }

  async function handleUpsertAsset(asset: PersonalAsset, isNew: boolean) {
    const cleanAsset: PersonalAsset = {
      ...asset,
      ownerId: user?.uid ?? asset.ownerId ?? 'demo',
    };
    if (user) await upsertCloudAsset(user.uid, cleanAsset, isNew);
    setPersonalAssets((prev) =>
      isNew
        ? [cleanAsset, ...prev]
        : prev.map((item) => (item.id === cleanAsset.id ? cleanAsset : item)),
    );
    showToast(
      isNew
        ? `Added "${cleanAsset.name}" to Personal Assets.`
        : `Updated "${cleanAsset.name}".`,
    );
  }

  async function handleDeleteAsset(assetId: string) {
    if (user) await deleteCloudAsset(user.uid, assetId);
    setPersonalAssets((prev) => prev.filter((item) => item.id !== assetId));
    showToast('Removed personal asset.');
  }

  async function handleUpsertLoan(loan: LoanRecord, isNew: boolean) {
    const cleanLoan: LoanRecord = {
      ...loan,
      ownerId: user?.uid ?? loan.ownerId ?? 'demo',
    };
    if (user) await upsertCloudLoan(user.uid, cleanLoan, isNew);
    setLoans((prev) =>
      isNew
        ? [cleanLoan, ...prev]
        : prev.map((item) => (item.id === cleanLoan.id ? cleanLoan : item)),
    );
    showToast(
      isNew
        ? `Logged ${cleanLoan.direction === 'GIVEN' ? 'loan given to' : 'loan borrowed from'} ${cleanLoan.counterparty}.`
        : `Updated loan record for ${cleanLoan.counterparty}.`,
    );
  }

  async function handleDeleteLoan(loanId: string) {
    if (user) await deleteCloudLoan(user.uid, loanId);
    setLoans((prev) => prev.filter((item) => item.id !== loanId));
    showToast('Removed loan entry.');
  }

  async function handleSaveWealthSettings(next: WealthSettings) {
    if (user) await upsertCloudWealthSettings(user.uid, next);
    setWealthSettings(next);
    showToast('Saved personal reserves and wealth planning parameters.');
  }

  async function handleSeedCloudSample() {
    if (!user) return;
    setCloudLoading(true);
    try {
      await seedSamplePortfolioToCloud(user.uid, currentPortfolioId);
      const cloudData = await fetchCloudPortfolio(user.uid);
      setPortfolios(cloudData.portfolios);
      setHoldings(cloudData.holdings);
      setFunds(cloudData.funds);
      setDividends(cloudData.dividends);
      setAlerts(cloudData.alerts);
      setTrades(cloudData.trades);
      setLoans(cloudData.loans);
      setPersonalAssets(cloudData.personalAssets);
      setWealthSettings(cloudData.wealthSettings);
      showToast('Starter KMI-30, Mutual & Retirement portfolio loaded to your cloud account.');
    } finally {
      setCloudLoading(false);
    }
  }

  async function handleSyncLocalToGoogleCloud() {
    if (!user) return;
    setSyncingCloud(true);
    try {
      const localState = loadLocalPortfolio();
      await syncLocalPortfolioToCloud(user.uid, localState);
      showToast(
        `Synced ${localState.portfolios.length} portfolio(s) and ${localState.holdings.length} stocks to ${user.email}.`,
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to push browser data to cloud.');
    } finally {
      setSyncingCloud(false);
    }
  }

  function handleExportExcel() {
    const file = downloadPortfolioExcel({
      portfolioName: activePortfolio?.name ?? 'Main Shariah Portfolio',
      summary,
      holdings: activeHoldings,
      funds: activeFunds,
      dividends: activeDividends,
      evaluatedAlerts,
      shariahBreakdown,
      kmi30Universe,
      universeMap,
      taxFilerStatus,
      mufapNavs,
      trades: activeTrades,
    });
    showToast(`Exported ${file}`);
  }

  const handleNavigateTarget = useCallback((target: DashboardNavigationTarget) => {
    setPortfolioMenuOpen(false);
    setMarketsMenuOpen(false);
    setToolsMenuOpen(false);
    if (target === 'holdings') {
      setActiveTab('portfolio');
      setPortfolioSubTab('holdings');
    } else if (target === 'funds') {
      setActiveTab('portfolio');
      setPortfolioSubTab('funds');
    } else if (target === 'assets') {
      setActiveTab('portfolio');
      setPortfolioSubTab('assets');
    } else if (target === 'wealth_loans') {
      setActiveTab('portfolio');
      setPortfolioSubTab('wealth_loans');
    } else if (target === 'screener') {
      setActiveTab('screener');
    } else if (target === 'rebalance') {
      setActiveTab('rebalance');
    } else if (target === 'dividends') {
      setActiveTab('tools');
      setToolsSubTab('dividends');
    } else if (target === 'fire') {
      setActiveTab('tools');
      setToolsSubTab('planners');
      setPreferredCalcTab('FIRE');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const openMarketsSection = useCallback((section: MarketsSection) => {
    setPreferredMarketsSection(section);
    setActiveTab('markets');
    setPortfolioMenuOpen(false);
    setMarketsMenuOpen(false);
    setToolsMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const openToolCalculator = useCallback((toolId: string) => {
    setPreferredToolId(toolId);
    setActiveTab('tools');
    setToolsSubTab('calculators');
    setPortfolioMenuOpen(false);
    setMarketsMenuOpen(false);
    setToolsMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      {/* Clean Minimal Top Brand Bar with Workspace Dropdown + Link Account */}
      <header className="bg-white border-b border-slate-200 shrink-0 relative z-40">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-13 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Mizan PSX Wealth
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div ref={workspaceMenuRef} className="relative">
              <button
                type="button"
                data-testid="header-workspace-menu-btn"
                aria-haspopup="menu"
                aria-expanded={workspaceMenuOpen}
                onClick={() => setWorkspaceMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <span>Actions</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              </button>

              {workspaceMenuOpen && (
                <div
                  role="menu"
                  aria-label="Portfolio and workspace actions"
                  data-testid="header-workspace-menu"
                  className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50 text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      setPortfolioManagerOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2.5"
                  >
                    <FolderKanban className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>Manage Portfolios ({portfolios.length})</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      setSnapModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2.5"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                    <span>Import Snapshot / CSV</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      handleExportExcel();
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2.5"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span>Export Excel Workbook</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={syncingMarket}
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      void syncMarketData(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-emerald-700 ${syncingMarket ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{syncingMarket ? 'Syncing Live PSX & MUFAP...' : 'Sync Live PSX & MUFAP'}</span>
                  </button>
                </div>
              )}
            </div>

            {authReady && (
              <button
                type="button"
                aria-label="Link Account and Cloud Sync"
                data-testid="link-account-btn"
                onClick={() => setLinkAccountOpen(true)}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 border transition-colors ${
                  user
                    ? 'text-emerald-900 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                    : 'text-slate-800 bg-slate-100 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {user ? (
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Link2 className="w-3.5 h-3.5 text-emerald-800" aria-hidden="true" />
                )}
                <span className="hidden sm:inline max-w-[140px] truncate">
                  {user ? user.email || user.displayName || 'Linked' : 'Link Account'}
                </span>
                <span className="sm:hidden">{user ? 'Linked' : 'Link'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Primary Top Menu Bar with Portfolio, Markets & Tools Interactive Dropdowns */}
      <div ref={topNavMenuRef} className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-3 relative">
          <nav
            aria-label="Primary Navigation"
            data-testid="top-nav-menu"
            className="flex flex-wrap sm:flex-nowrap items-center gap-0.5 sm:gap-1 py-1 min-w-0 w-full lg:w-auto"
          >
            {/* 1. Dashboard */}
            <button
              type="button"
              data-testid="nav-tab-overview"
              onClick={() => {
                setActiveTab('overview');
                setPortfolioMenuOpen(false);
                setMarketsMenuOpen(false);
                setToolsMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'instant' });
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'overview'
                  ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>Dashboard</span>
            </button>

            {/* 2. Portfolio & Wealth Dropdown */}
            <div className="relative">
              <button
                type="button"
                data-testid="nav-tab-portfolio"
                aria-haspopup="menu"
                aria-expanded={portfolioMenuOpen}
                onClick={() => {
                  setPortfolioMenuOpen((prev) => !prev);
                  setMarketsMenuOpen(false);
                  setToolsMenuOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'portfolio'
                    ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
                }`}
              >
                <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                <span>Portfolio &amp; Wealth</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${portfolioMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {portfolioMenuOpen && (
                <div
                  role="menu"
                  data-testid="portfolio-dropdown-menu"
                  className="absolute left-0 mt-1.5 w-[min(320px,calc(100vw-1.5rem))] bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50"
                >
                  <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Holdings &amp; Personal Assets
                  </div>
                  {(
                    [
                      {
                        id: 'holdings',
                        label: `PSX Holdings (${activeHoldings.length})`,
                        sub: 'Equity shares, trade book & analytics',
                        icon: Wallet,
                      },
                      {
                        id: 'funds',
                        label: `Mutual Funds & VPS (${activeFunds.length})`,
                        sub: 'MUFAP live sync, PQFT & Mahaana',
                        icon: Landmark,
                      },
                      {
                        id: 'assets',
                        label: `Gold, Cash & Other Assets (${personalAssets.length})`,
                        sub: 'Bullion, Bank Cash, CDNS & Real Estate',
                        icon: Coins,
                      },
                      {
                        id: 'wealth_loans',
                        label: 'Emergency Reserve & Loans',
                        sub: 'Receivables, borrowings & cash runway',
                        icon: Calculator,
                      },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const isSubActive = activeTab === 'portfolio' && portfolioSubTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        data-testid={`portfolio-menu-item-${item.id}`}
                        onClick={() => {
                          setActiveTab('portfolio');
                          setPortfolioSubTab(item.id);
                          setPortfolioMenuOpen(false);
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }}
                        className={`w-full px-3.5 py-2 text-left flex items-start gap-2.5 transition-colors ${
                          isSubActive ? 'bg-emerald-50 text-emerald-950' : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">{item.label}</div>
                          <div className="text-[11px] text-slate-500 truncate">{item.sub}</div>
                        </div>
                      </button>
                    );
                  })}

                  <div className="my-1.5 border-t border-slate-100" />
                  <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Active Account Switcher
                  </div>
                  <div className="max-h-36 overflow-y-auto px-1.5 space-y-0.5">
                    {portfolioMetrics.map((m) => {
                      const isCurrent = m.portfolio.id === currentPortfolioId;
                      return (
                        <button
                          key={m.portfolio.id}
                          type="button"
                          onClick={() => {
                            setActivePortfolioId(m.portfolio.id);
                            setActiveTab('portfolio');
                            setPortfolioMenuOpen(false);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 ${
                            isCurrent
                              ? 'bg-emerald-50 text-emerald-900 font-semibold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="truncate flex items-center gap-1.5">
                            {isCurrent && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                            <span className="truncate">{m.portfolio.name}</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                            {formatPkr(m.totalValueWithCash)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-1.5 pt-1.5 border-t border-slate-100 px-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPortfolioMenuOpen(false);
                        setPortfolioManagerOpen(true);
                      }}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 rounded-lg text-center"
                    >
                      Manage Accounts
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPortfolioMenuOpen(false);
                        setSnapModalOpen(true);
                      }}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 rounded-lg text-center"
                    >
                      Import File / Snap
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 3. Screener */}
            <button
              type="button"
              data-testid="nav-tab-screener"
              onClick={() => {
                setActiveTab('screener');
                setPortfolioMenuOpen(false);
                setMarketsMenuOpen(false);
                setToolsMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'instant' });
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'screener'
                  ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
              }`}
            >
              <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>Screener</span>
            </button>

            {/* 4. Diversify */}
            <button
              type="button"
              data-testid="nav-tab-rebalance"
              onClick={() => {
                setActiveTab('rebalance');
                setPortfolioMenuOpen(false);
                setMarketsMenuOpen(false);
                setToolsMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'instant' });
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'rebalance'
                  ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
              }`}
            >
              <Scale className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>Diversify</span>
            </button>

            {/* 5. Markets 3-Column Mega-Dropdown */}
            <div className="relative">
              <button
                type="button"
                data-testid="nav-tab-markets"
                aria-haspopup="menu"
                aria-expanded={marketsMenuOpen}
                onClick={() => {
                  setMarketsMenuOpen((prev) => !prev);
                  setPortfolioMenuOpen(false);
                  setToolsMenuOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'markets'
                    ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
                }`}
              >
                <Globe2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                <span>Markets</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${marketsMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {marketsMenuOpen && (
                <div
                  role="menu"
                  data-testid="markets-mega-menu"
                  className="fixed md:absolute left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 top-24 md:top-full mt-1.5 md:w-[740px] max-w-[calc(100vw-1.5rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 sm:p-5 z-50 max-h-[82vh] overflow-y-auto"
                >
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {/* Column 1: PSX Market */}
                    <div className="space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        PSX Market
                      </div>
                      <div className="space-y-1">
                        {(
                          [
                            { id: 'STOCKS', label: 'Stocks', icon: TrendingUp },
                            { id: 'INDICES', label: 'Indices', icon: BarChart3 },
                            { id: 'ANNOUNCEMENTS', label: 'Announcements', icon: Megaphone },
                            { id: 'FEAR_GREED', label: 'Fear & Greed Index', icon: Gauge },
                            { id: 'FIPI_LIPI', label: 'FIPI LIPI', icon: Briefcase },
                            { id: 'SHARIAH', label: 'Shariah Stocks', icon: ShieldCheck },
                          ] as const
                        ).map((entry) => {
                          const Icon = entry.icon;
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              role="menuitem"
                              data-testid={`markets-menu-${entry.id}`}
                              onClick={() => openMarketsSection(entry.id)}
                              className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-800 hover:bg-emerald-50 hover:text-emerald-900 flex items-center gap-2.5 transition-colors"
                            >
                              <Icon className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                              <span>{entry.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-600">KSE-100</span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {(marketStatus.kse100IndexPoints ?? 152840).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-600">KMI-30</span>
                          <span className="font-mono tabular-nums font-bold text-emerald-800">
                            {marketStatus.kmi30IndexPoints.toLocaleString()} (
                            {marketStatus.kmi30ChangePct >= 0 ? '+' : ''}
                            {marketStatus.kmi30ChangePct.toFixed(2)}%)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Column 2: Commodities, Fuel & Prize Bonds */}
                    <div className="space-y-3 md:border-l md:border-slate-100 md:pl-4">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Commodities, Fuel &amp; Prize Bonds
                      </div>
                      <div className="space-y-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openMarketsSection('COMMODITIES')}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-800 hover:bg-amber-50 flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Coins className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                            <span>Gold rate (24K/Tola)</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600">
                            {formatPkr(goldTola24kPkr)}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openMarketsSection('COMMODITIES')}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Coins className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>Silver rate (/Tola)</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600">
                            {formatPkr(silverTolaPkr)}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openMarketsSection('COMMODITIES')}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <TrendingUp className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                            <span>Crude oil (Brent)</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600">
                            ${(marketOverview?.commodities.find((c) => c.id === 'BRENT_CRUDE')?.price ?? 74.25).toFixed(2)}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openMarketsSection('COMMODITIES')}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Fuel className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                            <span>Petrol &amp; Diesel price</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600">
                            Rs {(marketOverview?.commodities.find((c) => c.id === 'PETROL_LITRE')?.price ?? 252.63).toFixed(2)}
                          </span>
                        </button>
                        <div className="my-1.5 border-t border-slate-100" />
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="markets-menu-PRIZE_BONDS"
                          onClick={() => openMarketsSection('PRIZE_BONDS')}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-emerald-900 bg-emerald-50/70 hover:bg-emerald-100 flex items-center justify-between gap-2"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Ticket className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Prize bond results &amp; checker</span>
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Column 3: Currencies & PKR Converter */}
                    <div className="space-y-3 md:border-l md:border-slate-100 md:pl-4">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Open-Market Currencies
                      </div>
                      <div className="space-y-1">
                        {(marketOverview?.forexRates.filter((f) => f.isFeatured) ?? [
                          { code: 'USD', name: 'US Dollar', buyPkr: 278.4, sellPkr: 279.6, changePct: 0.04, isFeatured: true },
                          { code: 'SAR', name: 'Saudi Riyal', buyPkr: 74.1, sellPkr: 74.6, changePct: 0.02, isFeatured: true },
                          { code: 'AED', name: 'UAE Dirham', buyPkr: 75.8, sellPkr: 76.2, changePct: 0.01, isFeatured: true },
                          { code: 'GBP', name: 'British Pound', buyPkr: 353.2, sellPkr: 355.4, changePct: 0.12, isFeatured: true },
                          { code: 'EUR', name: 'Euro', buyPkr: 293.0, sellPkr: 294.8, changePct: -0.05, isFeatured: true },
                          { code: 'CAD', name: 'Canadian Dollar', buyPkr: 195.4, sellPkr: 196.9, changePct: 0.03, isFeatured: true },
                        ]).map((fx) => (
                          <button
                            key={fx.code}
                            type="button"
                            role="menuitem"
                            onClick={() => openMarketsSection('FOREX')}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2"
                          >
                            <span className="font-medium text-slate-800">
                              {fx.code === 'USD' ? 'Dollar rate (USD)' : `${fx.code} · ${fx.name}`}
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              Rs {fx.sellPkr.toFixed(2)}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="pt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openMarketsSection('FOREX')}
                          className="flex-1 px-2.5 py-2 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg text-center"
                        >
                          More Currencies (+12)
                        </button>
                        <button
                          type="button"
                          data-testid="markets-menu-FOREX"
                          onClick={() => openMarketsSection('FOREX')}
                          className="flex-1 px-2.5 py-2 text-[11px] font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg text-center inline-flex items-center justify-center gap-1"
                        >
                          <BadgeDollarSign className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>PKR Converter</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 6. Tools Two-Pane Flyout */}
            <div className="relative">
              <button
                type="button"
                data-testid="nav-tab-tools"
                aria-haspopup="menu"
                aria-expanded={toolsMenuOpen}
                onClick={() => {
                  setToolsMenuOpen((prev) => !prev);
                  setPortfolioMenuOpen(false);
                  setMarketsMenuOpen(false);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'tools'
                    ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                <span>Tools</span>
                {dividendsBadgeCount > 0 && (
                  <span className="ml-0.5 text-[11px] font-mono tabular-nums font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.2 rounded">
                    {dividendsBadgeCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${toolsMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {toolsMenuOpen && (
                <div
                  role="menu"
                  data-testid="tools-flyout-menu"
                  className="fixed md:absolute left-3 right-3 md:left-auto md:right-0 top-24 md:top-full mt-1.5 md:w-[600px] max-w-[calc(100vw-1.5rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden z-50 max-h-[82vh] overflow-y-auto"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12">
                    {/* Left Category Rail */}
                    <div className="sm:col-span-4 bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200 p-3 space-y-1">
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Tools
                      </div>
                      {(
                        [
                          { id: 'GENERAL', label: 'General', icon: Wrench },
                          { id: 'STOCKS', label: 'Stocks', icon: TrendingUp },
                          { id: 'FOREX', label: 'Forex', icon: Globe2 },
                          { id: 'CRYPTO', label: 'Crypto', icon: Coins, tag: 'New' },
                          { id: 'ECONOMY', label: 'Economy', icon: Landmark },
                        ] as const
                      ).map((cat) => {
                        const Icon = cat.icon;
                        const activeCat = toolsFlyoutCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            data-testid={`tools-flyout-cat-${cat.id}`}
                            onClick={() => setToolsFlyoutCategory(cat.id)}
                            className={`w-full px-3 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                              activeCat
                                ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                                : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              <Icon className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              <span>{cat.label}</span>
                              {'tag' in cat && cat.tag && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                  {cat.tag}
                                </span>
                              )}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>

                    {/* Right Active Links Pane */}
                    <div className="sm:col-span-8 p-4 space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {TOOLS_FLYOUT_SECTIONS[toolsFlyoutCategory].heading}
                      </div>

                      <div className="space-y-3">
                        {TOOLS_FLYOUT_SECTIONS[toolsFlyoutCategory].groups.map((grp, gIdx) => (
                          <div key={gIdx} className="space-y-1">
                            {grp.groupTitle && (
                              <div className="pt-2 border-t border-slate-100 text-[11px] font-semibold text-slate-400">
                                {grp.groupTitle}
                              </div>
                            )}
                            {grp.links.map((lnk) => (
                              <button
                                key={lnk.toolId + lnk.label}
                                type="button"
                                role="menuitem"
                                data-testid={`tools-flyout-link-${lnk.toolId}`}
                                onClick={() => openToolCalculator(lnk.toolId)}
                                className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-emerald-50 transition-colors"
                              >
                                <div className="text-xs font-semibold text-slate-900">
                                  {lnk.label}
                                </div>
                                {lnk.subtitle && (
                                  <div className="text-[11px] text-slate-500">{lnk.subtitle}</div>
                                )}
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="tools-flyout-all-board"
                          onClick={() => openToolCalculator('salary_tax')}
                          className="px-3 py-1.5 text-[11px] font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg"
                        >
                          All Calculators Board
                        </button>
                        <button
                          type="button"
                          data-testid="tools-flyout-dividends"
                          onClick={() => {
                            setActiveTab('tools');
                            setToolsSubTab('dividends');
                            setToolsMenuOpen(false);
                          }}
                          className="px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1"
                        >
                          <Bell className="w-3 h-3" aria-hidden="true" />
                          <span>Dividends &amp; Alerts ({dividendsBadgeCount})</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </nav>

          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums shrink-0 whitespace-nowrap">
            <span>
              KMI-30{' '}
              <strong className="text-slate-800">
                {marketStatus.kmi30IndexPoints.toLocaleString()}
              </strong>{' '}
              <span
                className={
                  marketStatus.kmi30ChangePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                }
              >
                {marketStatus.kmi30ChangePct >= 0 ? '+' : ''}
                {marketStatus.kmi30ChangePct.toFixed(2)}%
              </span>
            </span>
            <span>·</span>
            <span>
              {mufapNavs.length} MUFAP · {summary.distinctStockCount}S
            </span>
          </div>
        </div>
      </div>

      {/* Main Viewport */}
      <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
        {authError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-800 text-xs px-4 py-3 rounded-xl flex items-center justify-between"
          >
            <span>{authError}</span>
            <button type="button" onClick={() => setAuthError(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {toastMessage && (
          <div
            role="status"
            className="bg-emerald-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg flex items-center justify-between"
          >
            <span>{toastMessage}</span>
            <button type="button" onClick={() => setToastMessage(null)} className="underline ml-4">
              Close
            </button>
          </div>
        )}

        {user && !cloudLoading && holdings.length === 0 && funds.length === 0 && personalAssets.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Google Cloud Sync Active ({user.email})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Your Firestore workspace for this Google account is empty. Import your local browser portfolios, upload a snapshot/PDF/Excel statement, or load a starter template.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingCloud}
                onClick={handleSyncLocalToGoogleCloud}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:opacity-50"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{syncingCloud ? 'Syncing...' : 'Sync Browser Portfolio to Cloud'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSnapModalOpen(true)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Import Snap / PDF / Excel
              </button>
              <button
                type="button"
                onClick={handleSeedCloudSample}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Load 10-Stock Sample
              </button>
            </div>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewView
            portfolioName={activePortfolio?.name ?? 'Main Long-Term Portfolio'}
            activePortfolioId={currentPortfolioId}
            portfolioMetrics={portfolioMetrics}
            allPortfolios={portfolios}
            allHoldings={holdings}
            allFunds={funds}
            personalAssets={personalAssets}
            goldTola24kPkr={goldTola24kPkr}
            silverTolaPkr={silverTolaPkr}
            loans={loans}
            wealthSettings={wealthSettings}
            realizedPnl={realizedPnl}
            pendingDividendCount={pendingDividendCount}
            summary={summary}
            holdings={activeHoldings}
            funds={activeFunds}
            shariahBreakdown={shariahBreakdown}
            evaluatedAlerts={evaluatedAlerts}
            universeMap={universeMap}
            kmi30IndexPoints={marketStatus.kmi30IndexPoints}
            kse100IndexPoints={marketStatus.kse100IndexPoints}
            indices={marketStatus.indices ?? DEFAULT_PSX_INDICES}
            onSelectPortfolio={(id) => setActivePortfolioId(id)}
            onNavigateTab={handleNavigateTarget}
            onOpenSnapModal={() => setSnapModalOpen(true)}
            onOpenPortfolioManager={() => setPortfolioManagerOpen(true)}
          />
        )}

        {/* Grouped Workspace 1: Portfolio & Wealth (Holdings | Mutual & VPS Funds | Gold, Cash & Assets | Emergency & Loans) */}
        {activeTab === 'portfolio' && (
          <div className="space-y-5">
            <div
              data-testid="portfolio-subnav"
              className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="inline-flex flex-wrap items-center gap-1">
                {(
                  [
                    {
                      id: 'holdings',
                      label: `PSX Holdings (${activeHoldings.length})`,
                      icon: Wallet,
                    },
                    {
                      id: 'funds',
                      label: `Mutual Funds & VPS (${activeFunds.length})`,
                      icon: Landmark,
                    },
                    {
                      id: 'assets',
                      label: `Gold, Cash & Other Assets (${personalAssets.length})`,
                      icon: Coins,
                    },
                    {
                      id: 'wealth_loans',
                      label: 'Emergency Reserve & Loans',
                      icon: Calculator,
                    },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = portfolioSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      data-testid={`portfolio-subtab-${sub.id}`}
                      onClick={() => setPortfolioSubTab(sub.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                        active
                          ? 'bg-emerald-800 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{sub.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="portfolio-subnav-select" className="text-xs text-slate-500 hidden sm:inline">
                  Account:
                </label>
                <select
                  id="portfolio-subnav-select"
                  data-testid="portfolio-subnav-select"
                  aria-label="Switch Active Portfolio"
                  value={currentPortfolioId}
                  onChange={(e) => setActivePortfolioId(e.target.value)}
                  className="h-8 px-2.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg max-w-[230px]"
                >
                  {portfolioMetrics.map((m) => (
                    <option key={m.portfolio.id} value={m.portfolio.id}>
                      {m.portfolio.name} ({formatPkr(m.totalValueWithCash)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {portfolioSubTab === 'holdings' && (
              <HoldingsView
                portfolioName={activePortfolio?.name ?? 'Main Long-Term Portfolio'}
                holdings={activeHoldings}
                trades={activeTrades}
                kmi30Universe={kmi30Universe}
                universeMap={universeMap}
                onLookupPsxSymbol={lookupPsxSymbol}
                onExecuteTrade={handleExecuteStockTrade}
                onUpdateHolding={handleUpdateHolding}
                onDeleteHolding={handleDeleteHolding}
                onDeleteTrade={handleDeleteTrade}
                onOpenSnapModal={() => setSnapModalOpen(true)}
              />
            )}

            {portfolioSubTab === 'funds' && (
              <FundsRetirementView
                funds={activeFunds}
                mufapNavs={mufapNavs}
                mufapSource={marketStatus.mufapSource}
                lastSyncedAt={marketStatus.lastSyncedAt}
                syncing={syncingMarket}
                holdings={activeHoldings}
                universeMap={universeMap}
                onSyncMufap={async () => {
                  manualNavOverrideIdsRef.current.clear();
                  await syncMarketData(true);
                  showToast('Synced live MUFAP NAVs and auto-revalued mutual & pension accounts.');
                }}
                onAddFund={handleAddFund}
                onUpdateFund={handleUpdateFund}
                onDeleteFund={handleDeleteFund}
                onOpenSnapModal={() => setSnapModalOpen(true)}
              />
            )}

            {portfolioSubTab === 'assets' && (
              <PersonalAssetsView
                ownerId={user?.uid ?? 'demo'}
                assets={personalAssets}
                goldTola24kPkr={goldTola24kPkr}
                silverTolaPkr={silverTolaPkr}
                onUpsertAsset={handleUpsertAsset}
                onDeleteAsset={handleDeleteAsset}
                onOpenImportModal={() => setSnapModalOpen(true)}
              />
            )}

            {portfolioSubTab === 'wealth_loans' && (
              <WealthCalculatorsView
                mode="NET_WORTH_LOANS"
                ownerId={user?.uid ?? 'demo'}
                allPortfolios={portfolios}
                allHoldings={holdings}
                allFunds={funds}
                personalAssets={personalAssets}
                goldTola24kPkr={goldTola24kPkr}
                silverTolaPkr={silverTolaPkr}
                universeMap={universeMap}
                loans={loans}
                wealthSettings={wealthSettings}
                onUpsertLoan={handleUpsertLoan}
                onDeleteLoan={handleDeleteLoan}
                onSaveWealthSettings={handleSaveWealthSettings}
              />
            )}
          </div>
        )}

        {activeTab === 'screener' && (
          <Kmi30ScreenerView
            kmi30Universe={kmi30Universe}
            holdings={activeHoldings}
            maxStockCap={maxStockCap}
            onQuickAddStock={async (stock, qty, cost) => {
              await handleExecuteStockTrade({
                symbol: stock.symbol,
                side: 'BUY',
                shares: qty,
                price: cost,
                shariahCategory: stock.shariahCategory,
                tradeDate: new Date().toISOString().slice(0, 10),
                note: 'Added from Shariah Screener',
              });
            }}
          />
        )}

        {activeTab === 'rebalance' && (
          <RebalanceView
            portfolioName={activePortfolio?.name ?? 'Main Long-Term Portfolio'}
            holdings={activeHoldings}
            funds={activeFunds}
            portfolioFreeCash={activePortfolio?.freeCash ?? 0}
            kmi30Universe={kmi30Universe}
            universeMap={universeMap}
            maxStockCap={maxStockCap}
          />
        )}

        {activeTab === 'markets' && (
          <MarketsHubView
            stocks={kmi30Universe}
            indices={marketStatus.indices ?? DEFAULT_PSX_INDICES}
            agmNotices={agmNotices}
            marketOverview={marketOverview}
            initialSection={preferredMarketsSection}
            onSelectStockSymbol={(sym) => {
              setActiveTab('screener');
              showToast(`Opened PSX Screener — search "${sym}" to view full financial ratios.`);
            }}
          />
        )}

        {/* Grouped Workspace 2: Tools (All Calculators Board | Dividends & Alerts | FIRE & Salary Planners) */}
        {activeTab === 'tools' && (
          <div className="space-y-5">
            <div
              data-testid="tools-subnav"
              className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="inline-flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  data-testid="tools-subtab-calculators"
                  onClick={() => setToolsSubTab('calculators')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                    toolsSubTab === 'calculators'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>All Calculators Board</span>
                </button>

                <button
                  type="button"
                  data-testid="tools-subtab-dividends"
                  onClick={() => setToolsSubTab('dividends')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                    toolsSubTab === 'dividends'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dividends &amp; Price Alerts</span>
                  {dividendsBadgeCount > 0 && (
                    <span
                      className={`ml-0.5 text-[11px] font-mono tabular-nums font-semibold px-1.5 rounded ${
                        toolsSubTab === 'dividends'
                          ? 'bg-white text-emerald-900'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {dividendsBadgeCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="tools-subtab-planners"
                  onClick={() => setToolsSubTab('planners')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                    toolsSubTab === 'planners'
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>FIRE &amp; Salary Planners</span>
                </button>
              </div>
            </div>

            {toolsSubTab === 'calculators' && (
              <ToolsHubView
                initialToolId={preferredToolId}
                taxFilerStatus={taxFilerStatus}
                stocks={kmi30Universe}
                universeMap={universeMap}
                allHoldings={holdings}
                allFunds={funds}
                allPortfolios={portfolios}
                personalAssets={personalAssets}
                loans={loans}
                wealthSettings={wealthSettings}
                marketOverview={marketOverview}
              />
            )}

            {toolsSubTab === 'dividends' && (
              <DividendsAlertsView
                dividends={activeDividends}
                evaluatedAlerts={evaluatedAlerts}
                holdings={activeHoldings}
                kmi30Universe={kmi30Universe}
                agmNotices={agmNotices}
                taxFilerStatus={taxFilerStatus}
                onChangeFilerStatus={handleChangeFilerStatus}
                onAddDividend={handleAddDividend}
                onMarkDividendReceived={handleMarkDividendReceived}
                onConfirmDividend={handleConfirmDividend}
                onDismissPendingDividend={handleDismissPendingDividend}
                onConfirmAllPendingDividends={handleConfirmAllPendingDividends}
                onDeleteDividend={handleDeleteDividend}
                onAddAlert={handleAddAlert}
                onToggleAlert={handleToggleAlert}
                onDeleteAlert={handleDeleteAlert}
              />
            )}

            {toolsSubTab === 'planners' && (
              <WealthCalculatorsView
                mode="CALCULATORS"
                initialCalcTab={preferredCalcTab}
                ownerId={user?.uid ?? 'demo'}
                allPortfolios={portfolios}
                allHoldings={holdings}
                allFunds={funds}
                personalAssets={personalAssets}
                goldTola24kPkr={goldTola24kPkr}
                silverTolaPkr={silverTolaPkr}
                universeMap={universeMap}
                loans={loans}
                wealthSettings={wealthSettings}
                onUpsertLoan={handleUpsertLoan}
                onDeleteLoan={handleDeleteLoan}
                onSaveWealthSettings={handleSaveWealthSettings}
              />
            )}
          </div>
        )}
      </main>

      <SnapshotImportModal
        isOpen={snapModalOpen}
        onClose={() => setSnapModalOpen(false)}
        existingHoldings={activeHoldings}
        universeMap={universeMap}
        maxStockCap={maxStockCap}
        onCommitImport={handleCommitSnapshotImport}
      />

      <PortfolioManagerModal
        isOpen={portfolioManagerOpen}
        onClose={() => setPortfolioManagerOpen(false)}
        activePortfolioId={currentPortfolioId}
        portfolioMetrics={portfolioMetrics}
        onSelectPortfolio={(id) => setActivePortfolioId(id)}
        onCreatePortfolio={handleCreatePortfolio}
        onRenamePortfolio={handleRenamePortfolio}
        onDeletePortfolio={handleDeletePortfolio}
      />

      <LinkAccountModal
        isOpen={linkAccountOpen}
        onClose={() => setLinkAccountOpen(false)}
        user={user}
        syncingCloud={syncingCloud}
        syncingMarket={syncingMarket}
        portfolioMetrics={portfolioMetrics}
        mufapFundCount={mufapNavs.length}
        psxSymbolCount={kmi30Universe.length}
        onGoogleSignInOrSwitch={async () => {
          setAuthError(null);
          try {
            await signInWithGoogle();
            setLinkAccountOpen(false);
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Google sign-in cancelled.');
          }
        }}
        onGoogleSignOut={async () => {
          await signOutUser();
          setLinkAccountOpen(false);
        }}
        onSyncLocalToCloud={handleSyncLocalToGoogleCloud}
        onOpenPortfolioManager={() => setPortfolioManagerOpen(true)}
        onOpenSnapImport={() => setSnapModalOpen(true)}
        onNavigateToFunds={() => {
          setActiveTab('portfolio');
          setPortfolioSubTab('funds');
        }}
        onNavigateToLoans={() => {
          setActiveTab('portfolio');
          setPortfolioSubTab('wealth_loans');
        }}
        onSyncMarketNow={() => syncMarketData(true)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
