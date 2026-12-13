import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Calculator,
  CloudUpload,
  Download,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Layers,
  LogIn,
  LogOut,
  RefreshCw,
  Scale,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView } from './components/OverviewView';
import { HoldingsView, type StockTradeSubmitPayload } from './components/HoldingsView';
import { Kmi30ScreenerView } from './components/Kmi30ScreenerView';
import { RebalanceView } from './components/RebalanceView';
import { FundsRetirementView } from './components/FundsRetirementView';
import { DividendsAlertsView } from './components/DividendsAlertsView';
import { WealthCalculatorsView } from './components/WealthCalculatorsView';
import { SnapshotImportModal } from './components/SnapshotImportModal';
import { PortfolioManagerModal } from './components/PortfolioManagerModal';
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
import { downloadPortfolioExcel } from './utils/excelExport';
import {
  createRecordId,
  deleteCloudAlert,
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
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  FundAccount,
  Kmi30Stock,
  LoanRecord,
  MarketSyncStatus,
  MufapFundNav,
  PortfolioAccount,
  PortfolioStrategyType,
  PriceAlert,
  PsxHolding,
  RebalanceRow,
  TaxFilerStatus,
  TradeTransaction,
  WealthSettings,
} from './types/portfolio';

type NavTab =
  | 'overview'
  | 'holdings'
  | 'screener'
  | 'rebalance'
  | 'funds'
  | 'dividends'
  | 'wealth';

const TAB_LABELS: Record<NavTab, string> = {
  overview: 'Dashboard',
  holdings: 'Holdings',
  screener: 'Screener',
  rebalance: 'Diversify',
  funds: 'Funds',
  dividends: 'Dividends',
  wealth: 'Wealth & Plan',
};

function AppShell() {
  const initialLocal = useMemo(() => loadLocalPortfolio(), []);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [snapModalOpen, setSnapModalOpen] = useState(false);
  const [portfolioManagerOpen, setPortfolioManagerOpen] = useState(false);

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

  // Multi-Portfolio State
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
      const res = await fetch(`/api/market/sync${force ? '?force=1' : ''}`);
      if (!res.ok) throw new Error('Market sync unavailable');
      const data = (await res.json()) as {
        stocks: Kmi30Stock[];
        mufapFunds: MufapFundNav[];
        dividendAnnouncements?: DividendAnnouncement[];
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
      if (data.status) {
        setMarketStatus(data.status);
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

  async function handleAddCashToFreeCash(addPkr: number) {
    if (!activePortfolio || addPkr <= 0) return;
    const updated: PortfolioAccount = {
      ...activePortfolio,
      freeCash: Number(((activePortfolio.freeCash ?? 0) + addPkr).toFixed(2)),
    };
    if (user) await upsertCloudPortfolio(user.uid, updated, false);
    setPortfolios((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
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

  async function handleAddOrMergeHolding(draft: Omit<PsxHolding, 'id' | 'ownerId'>) {
    const targetPortfolioId = draft.portfolioId || currentPortfolioId;
    const existing = holdings.find(
      (h) =>
        (h.portfolioId || DEFAULT_PORTFOLIO_ID) === targetPortfolioId &&
        h.symbol === draft.symbol,
    );
    if (existing) {
      const totalShares = existing.shares + draft.shares;
      const weightedAvg =
        totalShares > 0
          ? (existing.shares * existing.avgCost + draft.shares * draft.avgCost) / totalShares
          : draft.avgCost;
      const updated: PsxHolding = {
        ...existing,
        portfolioId: existing.portfolioId || targetPortfolioId,
        shares: totalShares,
        avgCost: Number(weightedAvg.toFixed(2)),
        currentPrice: draft.currentPrice,
        source: draft.source,
      };
      if (user) await upsertCloudHolding(user.uid, updated, false);
      setHoldings((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
      showToast(`Updated ${updated.symbol} position (${updated.shares} shares).`);
      return;
    }

    const newHolding: PsxHolding = {
      ...draft,
      portfolioId: targetPortfolioId,
      id: createRecordId(`hold_${draft.symbol}`),
      ownerId: user?.uid ?? 'demo',
    };
    if (user) await upsertCloudHolding(user.uid, newHolding, true);
    setHoldings((prev) => [...prev, newHolding]);
    showToast(`Added ${newHolding.symbol} to ${activePortfolio?.name ?? 'portfolio'}.`);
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

  async function handleApplyRebalance(rows: RebalanceRow[]) {
    const rowMap = new Map(rows.filter((r) => r.deltaShares !== 0).map((r) => [r.symbol, r]));
    if (rowMap.size === 0) return;

    const todayStr = new Date().toISOString().slice(0, 10);
    const nextHoldings: PsxHolding[] = [];
    const newTrades: TradeTransaction[] = [];

    for (const h of holdings) {
      const belongsHere = (h.portfolioId || DEFAULT_PORTFOLIO_ID) === currentPortfolioId;
      const order = belongsHere ? rowMap.get(h.symbol) : undefined;
      if (!order) {
        nextHoldings.push(h);
        continue;
      }

      const side = order.deltaShares > 0 ? 'BUY' : 'SELL';
      const qty = Math.abs(order.deltaShares);
      const realized =
        side === 'SELL' ? Number(((order.livePrice - h.avgCost) * qty).toFixed(2)) : 0;
      const tradeEntry: TradeTransaction = {
        id: createRecordId(`trd_reb_${h.symbol}`),
        ownerId: user?.uid ?? 'demo',
        portfolioId: currentPortfolioId,
        symbol: h.symbol,
        side,
        shares: qty,
        price: Number(order.livePrice.toFixed(2)),
        totalAmount: Number((qty * order.livePrice).toFixed(2)),
        realizedPnl: realized,
        tradeDate: todayStr,
        note: 'Portfolio Rebalance',
      };
      newTrades.push(tradeEntry);
      if (user) await recordCloudTrade(user.uid, tradeEntry);

      if (order.targetShares <= 0) {
        if (user) await deleteCloudHolding(user.uid, h.id);
        continue;
      }
      const updated: PsxHolding = {
        ...h,
        portfolioId: h.portfolioId || currentPortfolioId,
        shares: order.targetShares,
        currentPrice: order.livePrice,
      };
      if (user) await upsertCloudHolding(user.uid, updated, false);
      nextHoldings.push(updated);
    }

    setHoldings(nextHoldings);
    if (newTrades.length > 0) {
      setTrades((prev) => [...newTrades, ...prev]);
    }
    showToast(`Applied ${rowMap.size} rebalance trade${rowMap.size === 1 ? '' : 's'} to PSX holdings.`);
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

  async function handleCommitSnapshotImport(
    importedHoldings: ExtractedHoldingDraft[],
    importedFunds: ExtractedFundDraft[],
    source: 'INVESTIFY_SNAP' | 'INVESTIFY_CSV',
  ) {
    for (const h of importedHoldings) {
      const sym = h.symbol.trim().toUpperCase();
      const quote = universeMap[sym];
      await handleAddOrMergeHolding({
        symbol: sym,
        name: h.name || quote?.name || sym,
        sector: quote?.sector ?? 'PSX Equity',
        shariahCategory: quote?.shariahCategory ?? 'Other Shariah',
        shares: h.shares,
        avgCost: h.avgCost,
        currentPrice: h.currentPrice ?? quote?.price ?? h.avgCost,
        isKmi30: Boolean(quote),
        source,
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
    showToast(
      `Imported ${importedHoldings.length} PSX holdings and ${importedFunds.length} fund accounts.`,
    );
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
      setWealthSettings(cloudData.wealthSettings);
      showToast('Starter KMI-30, PQFT & Mahaana portfolio loaded to your cloud account.');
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

  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'holdings', label: 'Holdings', icon: Wallet },
    { id: 'screener', label: 'Screener', icon: Layers },
    { id: 'rebalance', label: 'Diversify', icon: Scale },
    { id: 'funds', label: 'Funds', icon: Landmark },
    { id: 'dividends', label: 'Dividends', icon: Bell },
    { id: 'wealth', label: 'Wealth & Plan', icon: Calculator },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-hidden">
      {/* Compact Top Utility Header */}
      <header className="bg-white border-b border-slate-200 shrink-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Mizan PSX<span className="hidden sm:inline"> Wealth</span>
            </span>

            {/* Active Portfolio Quick Selector + Manager */}
            <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-[320px] sm:pl-3 sm:border-l sm:border-slate-200">
              <select
                aria-label="Active Portfolio"
                data-testid="header-portfolio-select"
                value={currentPortfolioId}
                onChange={(e) => setActivePortfolioId(e.target.value)}
                className="h-8 px-2 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg min-w-0 flex-1 w-full truncate focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                {portfolioMetrics.map((m) => (
                  <option key={m.portfolio.id} value={m.portfolio.id}>
                    {m.portfolio.name} ({formatPkr(m.totalValueWithCash)})
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Manage Portfolios"
                data-testid="manage-portfolios-btn"
                onClick={() => setPortfolioManagerOpen(true)}
                className="inline-flex items-center gap-1 h-8 px-2 sm:px-2.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <FolderKanban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline">Portfolios ({portfolios.length})</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => syncMarketData(true)}
              disabled={syncingMarket}
              className="hidden lg:inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingMarket ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncingMarket ? 'Syncing...' : 'Sync PSX'}</span>
            </button>

            <button
              type="button"
              aria-label="Import Snap"
              onClick={() => setSnapModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Import Snap</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-3 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export Excel</span>
              <span className="sm:hidden">Excel</span>
            </button>

            {authReady &&
              (user ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Switch Google Account"
                    data-testid="switch-google-account-btn"
                    onClick={async () => {
                      setAuthError(null);
                      try {
                        await signInWithGoogle();
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Account switch cancelled.');
                      }
                    }}
                    title={`Connected: ${user.email ?? user.displayName ?? 'Google Account'} — Click to switch account`}
                    className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    <span className="hidden md:inline max-w-[130px] truncate">
                      {user.email || user.displayName || 'Google Sync'}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Sign Out"
                    onClick={() => signOutUser()}
                    title="Sign out"
                    className="inline-flex items-center gap-1 h-8 px-2 sm:px-2.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden lg:inline">Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label="Google Cloud Sync"
                  data-testid="google-cloud-sync-btn"
                  onClick={async () => {
                    setAuthError(null);
                    try {
                      await signInWithGoogle();
                    } catch (err) {
                      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Google Cloud Sync</span>
                </button>
              ))}
          </div>
        </div>
      </header>

      {/* Primary Top Menu Navigation Bar */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-3">
          <nav
            aria-label="Primary Navigation"
            data-testid="top-nav-menu"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1 min-w-0"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    window.scrollTo({ top: 0, behavior: 'instant' });
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-emerald-800 text-emerald-900 bg-emerald-50/50 rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.id === 'dividends' && dividendsBadgeCount > 0 && (
                    <span className="ml-0.5 text-[11px] font-mono tabular-nums font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.2 rounded">
                      {dividendsBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums shrink-0 whitespace-nowrap">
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
              {summary.distinctStockCount}S · {activeFunds.length}F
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

        {user && !cloudLoading && holdings.length === 0 && funds.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Google Cloud Sync Active ({user.email})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Your Firestore workspace for this Google account is empty. Import your local browser portfolios, upload a snapshot, or load a starter template.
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
                Upload Snapshot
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
            onNavigateTab={(t) => setActiveTab(t)}
            onOpenSnapModal={() => setSnapModalOpen(true)}
            onOpenPortfolioManager={() => setPortfolioManagerOpen(true)}
          />
        )}

        {activeTab === 'holdings' && (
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
            onApplyRebalance={handleApplyRebalance}
            onQuickAddStock={async (stock, qty, cost) => {
              await handleExecuteStockTrade({
                symbol: stock.symbol,
                side: 'BUY',
                shares: qty,
                price: cost,
                shariahCategory: stock.shariahCategory,
                tradeDate: new Date().toISOString().slice(0, 10),
                note: 'Diversification Buy',
              });
            }}
            onAddCashToFreeCash={handleAddCashToFreeCash}
          />
        )}

        {activeTab === 'funds' && (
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

        {activeTab === 'dividends' && (
          <DividendsAlertsView
            dividends={activeDividends}
            evaluatedAlerts={evaluatedAlerts}
            holdings={activeHoldings}
            kmi30Universe={kmi30Universe}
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

        {activeTab === 'wealth' && (
          <WealthCalculatorsView
            ownerId={user?.uid ?? 'demo'}
            allPortfolios={portfolios}
            allHoldings={holdings}
            allFunds={funds}
            universeMap={universeMap}
            loans={loans}
            wealthSettings={wealthSettings}
            onUpsertLoan={handleUpsertLoan}
            onDeleteLoan={handleDeleteLoan}
            onSaveWealthSettings={handleSaveWealthSettings}
          />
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
