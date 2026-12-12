import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  Download,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Layers,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Scale,
  ShieldCheck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView } from './components/OverviewView';
import { HoldingsView, type StockTradeSubmitPayload } from './components/HoldingsView';
import { Kmi30ScreenerView } from './components/Kmi30ScreenerView';
import { RebalanceView } from './components/RebalanceView';
import { FundsRetirementView } from './components/FundsRetirementView';
import { DividendsAlertsView } from './components/DividendsAlertsView';
import { SnapshotImportModal } from './components/SnapshotImportModal';
import { PortfolioManagerModal } from './components/PortfolioManagerModal';
import { DEFAULT_PORTFOLIO_ID, KMI30_UNIVERSE, MUFAP_REFERENCE_FUNDS } from './data/kmi30Universe';
import {
  calculatePortfolioSummary,
  computeShariahCategoryBreakdown,
  evaluateAlerts,
  executeStockTrade,
  filterPortfolioRecords,
  formatPkr,
  summarizeAllPortfolios,
} from './utils/portfolioMath';
import { downloadPortfolioExcel } from './utils/excelExport';
import {
  createRecordId,
  deleteCloudAlert,
  deleteCloudDividend,
  deleteCloudFund,
  deleteCloudHolding,
  deleteCloudPortfolioCascade,
  deleteCloudTrade,
  ensureUserProfile,
  fetchCloudPortfolio,
  loadLocalPortfolio,
  recordCloudTrade,
  saveLocalPortfolio,
  seedSamplePortfolioToCloud,
  updateCloudUserSettings,
  upsertCloudAlert,
  upsertCloudDividend,
  upsertCloudFund,
  upsertCloudHolding,
  upsertCloudPortfolio,
} from './services/portfolioStore';
import type {
  DividendRecord,
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  FundAccount,
  Kmi30Stock,
  MarketSyncStatus,
  MufapFundNav,
  PortfolioAccount,
  PriceAlert,
  PsxHolding,
  RebalanceRow,
  TaxFilerStatus,
  TradeTransaction,
} from './types/portfolio';

type NavTab = 'overview' | 'holdings' | 'screener' | 'rebalance' | 'funds' | 'dividends';

const TAB_LABELS: Record<NavTab, string> = {
  overview: 'Overview',
  holdings: 'PSX Holdings',
  screener: 'KMI-30 & KSE-100 Shariah',
  rebalance: 'Diversify & Rebalance',
  funds: 'Funds & Retirement',
  dividends: 'Dividends & Alerts',
};

function AppShell() {
  const initialLocal = useMemo(() => loadLocalPortfolio(), []);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapModalOpen, setSnapModalOpen] = useState(false);
  const [portfolioManagerOpen, setPortfolioManagerOpen] = useState(false);

  // Auth & Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Market State
  const [kmi30Universe, setKmi30Universe] = useState<Kmi30Stock[]>(KMI30_UNIVERSE);
  const [mufapNavs, setMufapNavs] = useState<MufapFundNav[]>(MUFAP_REFERENCE_FUNDS);
  const [marketStatus, setMarketStatus] = useState<MarketSyncStatus>({
    psxSource: 'REFERENCE_SNAPSHOT',
    mufapSource: 'REFERENCE_SNAPSHOT',
    lastSyncedAt: new Date().toISOString(),
    kmi30IndexPoints: 178420.5,
    kmi30ChangePct: 0.84,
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

  const [toastMessage, setToastMessage] = useState<string | null>(null);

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
  ]);

  // Auth listener & Firestore load
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setCloudLoading(true);
        try {
          const profile = await ensureUserProfile(nextUser);
          setTaxFilerStatus(profile.taxFilerStatus);
          setMinStockTarget(profile.minStockTarget);
          setMaxStockCap(profile.maxStockCap);
          const cloudData = await fetchCloudPortfolio(nextUser.uid);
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
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to load cloud portfolio.');
        } finally {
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
      }
    });
    return unsub;
  }, []);

  const syncMarketData = useCallback(async (force = false) => {
    setSyncingMarket(true);
    try {
      const res = await fetch(`/api/market/sync${force ? '?force=1' : ''}`);
      if (!res.ok) throw new Error('Market sync unavailable');
      const data = (await res.json()) as {
        stocks: Kmi30Stock[];
        mufapFunds: MufapFundNav[];
        status: MarketSyncStatus;
      };
      if (Array.isArray(data.stocks) && data.stocks.length > 0) {
        setKmi30Universe(data.stocks);
      }
      if (Array.isArray(data.mufapFunds) && data.mufapFunds.length > 0) {
        setMufapNavs(data.mufapFunds);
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
      ),
    [activeHoldings, activeFunds, activeDividends, universeMap, taxFilerStatus, minStockTarget, maxStockCap],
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

  function showToast(msg: string) {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }

  // Portfolio Account Mutations
  async function handleCreatePortfolio(name: string, description: string) {
    const newPortfolio: PortfolioAccount = {
      id: createRecordId('pf'),
      ownerId: user?.uid ?? 'demo',
      name: name.trim().slice(0, 80),
      description: description.trim().slice(0, 200),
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
  ) {
    const updated: PortfolioAccount = {
      ...portfolio,
      name: nextName.trim().slice(0, 80),
      description: nextDescription.trim().slice(0, 200),
    };
    if (user) await upsertCloudPortfolio(user.uid, updated, false);
    setPortfolios((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`Renamed portfolio to "${updated.name}".`);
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

  async function handleDeleteFund(id: string) {
    if (user) await deleteCloudFund(user.uid, id);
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
        lastUpdatedSource: 'SNAP_UPLOAD',
      });
    }
    showToast(
      `Imported ${importedHoldings.length} PSX holdings and ${importedFunds.length} fund accounts.`,
    );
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
      showToast('Starter KMI-30, PQFT & Mahaana portfolio loaded to your cloud account.');
    } finally {
      setCloudLoading(false);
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
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'holdings', label: 'PSX Holdings', icon: Wallet },
    { id: 'screener', label: 'Shariah Screener', icon: Layers },
    { id: 'rebalance', label: 'Diversify & Rebalance', icon: Scale },
    { id: 'funds', label: 'Funds & Retirement', icon: Landmark },
    { id: 'dividends', label: 'Dividends & Alerts', icon: Bell },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Mizan PSX Wealth
          </span>
        </div>

        {/* Active Portfolio Switcher in Sidebar */}
        <div className="p-4 border-b border-slate-200 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">Active Portfolio</span>
            <button
              type="button"
              onClick={() => setPortfolioManagerOpen(true)}
              className="font-medium text-emerald-800 hover:text-emerald-950 underline underline-offset-2"
            >
              Manage ({portfolios.length})
            </button>
          </div>
          <select
            aria-label="Select portfolio in sidebar"
            value={currentPortfolioId}
            onChange={(e) => setActivePortfolioId(e.target.value)}
            className="w-full h-9 px-2.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {portfolioMetrics.map((m) => (
              <option key={m.portfolio.id} value={m.portfolio.id}>
                {m.portfolio.name} ({formatPkr(m.totalValue)})
              </option>
            ))}
          </select>
        </div>

        <nav aria-label="Primary Sidebar" className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'dividends' && triggeredCount > 0 && (
                  <span className="text-xs font-mono tabular-nums font-semibold text-amber-700">
                    {triggeredCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Market & Tracked Summary */}
        <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
          <div className="space-y-1.5">
            <div className="font-medium text-slate-500">KMI-30 Index</div>
            <div className="flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-sm font-semibold text-slate-900">
                {marketStatus.kmi30IndexPoints.toLocaleString()}
              </span>
              <span
                className={
                  marketStatus.kmi30ChangePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                }
              >
                {marketStatus.kmi30ChangePct >= 0 ? '+' : ''}
                {marketStatus.kmi30ChangePct.toFixed(2)}%
              </span>
            </div>
            {marketStatus.kse100IndexPoints && (
              <div className="flex items-baseline justify-between font-mono tabular-nums text-[11px] text-slate-600">
                <span>KSE-100: {marketStatus.kse100IndexPoints.toLocaleString()}</span>
                <span
                  className={
                    (marketStatus.kse100ChangePct ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {(marketStatus.kse100ChangePct ?? 0) >= 0 ? '+' : ''}
                  {(marketStatus.kse100ChangePct ?? 0).toFixed(2)}%
                </span>
              </div>
            )}
            <div className="text-slate-500">
              {marketStatus.psxSource === 'LIVE_DPS_PSX'
                ? 'Live dps.psx.com.pk'
                : 'DPS PSX Reference'}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Tracked</span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {summary.distinctStockCount} Stocks · {activeFunds.length} Funds
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">Mizan PSX Wealth</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500">Portfolio</span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPortfolioManagerOpen(true);
                  }}
                  className="font-medium text-emerald-800 underline"
                >
                  New / Delete
                </button>
              </div>
              <select
                aria-label="Mobile drawer portfolio selector"
                value={currentPortfolioId}
                onChange={(e) => setActivePortfolioId(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg"
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <nav className="p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active ? 'bg-emerald-50 text-emerald-900' : 'text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 shrink-0"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* Quick Portfolio Switcher + Manage Button */}
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                aria-label="Active Portfolio"
                data-testid="header-portfolio-select"
                value={currentPortfolioId}
                onChange={(e) => setActivePortfolioId(e.target.value)}
                className="h-9 px-2 sm:px-2.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg max-w-[125px] sm:max-w-[190px] truncate focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Manage Portfolios"
                data-testid="manage-portfolios-btn"
                onClick={() => setPortfolioManagerOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-2 sm:px-2.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Portfolios</span>
              </button>
            </div>

            <div className="hidden sm:flex items-center text-sm font-medium text-slate-600 truncate">
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="text-slate-900 font-semibold truncate">{TAB_LABELS[activeTab]}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => syncMarketData(true)}
              disabled={syncingMarket}
              className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Import Snap</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export Excel</span>
              <span className="sm:hidden">Excel</span>
            </button>

            {authReady &&
              (user ? (
                <button
                  type="button"
                  aria-label="Sign Out"
                  onClick={() => signOutUser()}
                  title={user.email ?? 'Sign out'}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Cloud Sync"
                  onClick={async () => {
                    setAuthError(null);
                    try {
                      await signInWithGoogle();
                    } catch (err) {
                      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Cloud Sync</span>
                </button>
              ))}
          </div>
        </header>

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
                  Cloud Portfolio Connected ({user.email})
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Your Firestore portfolio is empty. Upload your Investify.pk / PQFT / Mahaana snapshots or load a 10-stock KMI-30 starter template.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSnapModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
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
              portfolioName={activePortfolio?.name ?? 'Main Shariah Portfolio'}
              realizedPnl={realizedPnl}
              summary={summary}
              holdings={activeHoldings}
              funds={activeFunds}
              shariahBreakdown={shariahBreakdown}
              evaluatedAlerts={evaluatedAlerts}
              universeMap={universeMap}
              minStockTarget={minStockTarget}
              maxStockCap={maxStockCap}
              kmi30IndexPoints={marketStatus.kmi30IndexPoints}
              kse100IndexPoints={marketStatus.kse100IndexPoints}
              onNavigateTab={(t) => setActiveTab(t)}
              onOpenSnapModal={() => setSnapModalOpen(true)}
              onOpenPortfolioManager={() => setPortfolioManagerOpen(true)}
            />
          )}

          {activeTab === 'holdings' && (
            <HoldingsView
              portfolioName={activePortfolio?.name ?? 'Main Shariah Portfolio'}
              holdings={activeHoldings}
              trades={activeTrades}
              kmi30Universe={kmi30Universe}
              universeMap={universeMap}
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
              holdings={activeHoldings}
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
            />
          )}

          {activeTab === 'funds' && (
            <FundsRetirementView
              funds={activeFunds}
              mufapNavs={mufapNavs}
              mufapSource={marketStatus.mufapSource}
              syncing={syncingMarket}
              holdings={activeHoldings}
              universeMap={universeMap}
              onSyncMufap={() => syncMarketData(true)}
              onAddFund={handleAddFund}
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
              onDeleteDividend={handleDeleteDividend}
              onAddAlert={handleAddAlert}
              onToggleAlert={handleToggleAlert}
              onDeleteAlert={handleDeleteAlert}
            />
          )}
        </main>
      </div>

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
