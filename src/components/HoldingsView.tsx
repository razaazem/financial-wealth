import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Pencil,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import type {
  Kmi30Stock,
  PsxHolding,
  TradeSide,
  TradeTransaction,
} from '../types/portfolio';
import { formatPkr } from '../utils/portfolioMath';
import { SHARIAH_CATEGORIES } from '../data/kmi30Universe';
import { StockSparklineSvg } from './PortfolioCharts';

export interface StockTradeSubmitPayload {
  symbol: string;
  side: TradeSide;
  shares: number;
  price: number;
  shariahCategory?: string;
  tradeDate: string;
  note: string;
}

interface HoldingsViewProps {
  portfolioName: string;
  holdings: PsxHolding[];
  trades: TradeTransaction[];
  kmi30Universe: Kmi30Stock[];
  universeMap: Record<string, Kmi30Stock>;
  onLookupPsxSymbol?: (symbol: string) => Promise<Kmi30Stock | null>;
  onExecuteTrade: (payload: StockTradeSubmitPayload) => Promise<{ ok: boolean; error?: string }>;
  onUpdateHolding: (holding: PsxHolding) => Promise<void>;
  onDeleteHolding: (holdingId: string) => Promise<void>;
  onDeleteTrade: (tradeId: string) => Promise<void>;
  onOpenSnapModal: () => void;
}

export function HoldingsView({
  portfolioName,
  holdings,
  trades,
  kmi30Universe,
  universeMap,
  onLookupPsxSymbol,
  onExecuteTrade,
  onUpdateHolding,
  onDeleteHolding,
  onDeleteTrade,
  onOpenSnapModal,
}: HoldingsViewProps) {
  const todayStr = new Date().toISOString().slice(0, 10);

  const [tradeSide, setTradeSide] = useState<TradeSide>('BUY');
  const [symbol, setSymbol] = useState(kmi30Universe[0]?.symbol ?? 'MEBL');
  const [shares, setShares] = useState('');
  const [execPrice, setExecPrice] = useState(
    String(kmi30Universe[0]?.price ?? ''),
  );
  const [customCategory, setCustomCategory] = useState<string>(SHARIAH_CATEGORIES[0]);
  const [tradeDate, setTradeDate] = useState(todayStr);
  const [tradeNote, setTradeNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const editPanelRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<string>(SHARIAH_CATEGORIES[0]);
  const [editShares, setEditShares] = useState('');
  const [editAvgCost, setEditAvgCost] = useState('');
  const [editCurrentPrice, setEditCurrentPrice] = useState('');
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [lookingUpSymbol, setLookingUpSymbol] = useState(false);

  // Holdings Ledger Filter & Sort Controls
  type HoldingsSortKey =
    | 'SR_NO'
    | 'WEIGHT_DESC'
    | 'WEIGHT_ASC'
    | 'SHARES_DESC'
    | 'SHARES_ASC'
    | 'VALUE_DESC'
    | 'PNL_DESC';
  type WeightFilterBand = 'ALL' | 'OVER_10' | 'MID_5_10' | 'UNDER_5';

  const [ledgerSort, setLedgerSort] = useState<HoldingsSortKey>('SR_NO');
  const [weightBandFilter, setWeightBandFilter] = useState<WeightFilterBand>('ALL');
  const [minSharesFilter, setMinSharesFilter] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const distinctCount = new Set(holdings.map((h) => h.symbol)).size;
  const cleanSymbol = symbol.trim().toUpperCase();
  const selectedUniverseStock = universeMap[cleanSymbol];
  const heldTarget = holdings.find((h) => h.symbol.toUpperCase() === cleanSymbol);

  useEffect(() => {
    if (!onLookupPsxSymbol || cleanSymbol.length < 2) return;
    // Fetch live full company quote from DPS PSX when symbol is typed and either unknown or synthesized without full company name
    const needsCompanyLookup =
      !selectedUniverseStock || selectedUniverseStock.isLivePsxDetected;
    if (!needsCompanyLookup) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookingUpSymbol(true);
      const found = await onLookupPsxSymbol(cleanSymbol);
      if (!cancelled) {
        setLookingUpSymbol(false);
        if (found && found.price > 0) {
          setExecPrice(found.price.toFixed(2));
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanSymbol, onLookupPsxSymbol, selectedUniverseStock?.symbol, selectedUniverseStock?.isLivePsxDetected]);

  function handleSymbolChange(nextRaw: string) {
    const upper = nextRaw.toUpperCase();
    setSymbol(upper);
    const quote = universeMap[upper.trim()];
    const held = holdings.find((h) => h.symbol.toUpperCase() === upper.trim());
    const suggestedPrice = quote?.price ?? held?.currentPrice ?? held?.avgCost;
    if (suggestedPrice && suggestedPrice > 0) {
      setExecPrice(suggestedPrice.toFixed(2));
    }
  }

  function handleSwitchSide(nextSide: TradeSide) {
    setErrorMsg(null);
    setTradeSide(nextSide);
    if (nextSide === 'SELL' && holdings.length > 0) {
      const currentHeld = holdings.find((h) => h.symbol.toUpperCase() === cleanSymbol);
      const target = currentHeld ?? holdings[0];
      setSymbol(target.symbol);
      const live = universeMap[target.symbol]?.price ?? target.currentPrice;
      if (live > 0) {
        setExecPrice(live.toFixed(2));
      }
      setShares('');
    } else if (nextSide === 'BUY') {
      const live = universeMap[cleanSymbol]?.price ?? heldTarget?.currentPrice;
      if (live && live > 0) {
        setExecPrice(live.toFixed(2));
      }
    }
  }

  function prefillRowTrade(h: PsxHolding, side: TradeSide) {
    setErrorMsg(null);
    setTradeSide(side);
    setSymbol(h.symbol);
    const live = universeMap[h.symbol]?.price ?? h.currentPrice;
    setExecPrice(live.toFixed(2));
    if (side === 'SELL') {
      setShares(String(h.shares));
    } else {
      setShares('');
    }
    const formEl = document.getElementById('trade-shares');
    formEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    formEl?.focus();
  }

  async function handleTradeSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const parsedShares = Number(shares);
    const parsedPrice = Number(execPrice);

    if (!cleanSymbol) {
      setErrorMsg('Please select or enter a PSX stock ticker.');
      return;
    }
    if (!Number.isFinite(parsedShares) || parsedShares <= 0) {
      setErrorMsg('Share quantity must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setErrorMsg('Execution price (PKR) must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onExecuteTrade({
        symbol: cleanSymbol,
        side: tradeSide,
        shares: parsedShares,
        price: parsedPrice,
        shariahCategory: selectedUniverseStock?.shariahCategory ?? customCategory,
        tradeDate,
        note: tradeNote,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Trade could not be executed.');
        return;
      }
      setShares('');
      setTradeNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not complete order.');
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(h: PsxHolding) {
    setEditErrorMsg(null);
    setEditingId(h.id);
    const quote = universeMap[h.symbol];
    setEditName(h.name || quote?.name || h.symbol);
    setEditCategory(h.shariahCategory || quote?.shariahCategory || SHARIAH_CATEGORIES[0]);
    setEditShares(String(h.shares));
    setEditAvgCost(String(h.avgCost));
    setEditCurrentPrice(String(quote?.price ?? h.currentPrice));
    setTimeout(() => {
      editPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingHolding) return;
    setEditErrorMsg(null);

    const nextShares = Number(editShares);
    const nextCost = Number(editAvgCost);
    const nextPrice = Number(editCurrentPrice);
    if (!editName.trim()) {
      setEditErrorMsg('Company name is required.');
      return;
    }
    if (!Number.isFinite(nextShares) || nextShares <= 0) {
      setEditErrorMsg('Shares must be greater than 0.');
      return;
    }
    if (!Number.isFinite(nextCost) || nextCost < 0) {
      setEditErrorMsg('Average cost cannot be negative.');
      return;
    }
    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      setEditErrorMsg('Current price cannot be negative.');
      return;
    }

    setSavingEdit(true);
    try {
      await onUpdateHolding({
        ...editingHolding,
        name: editName.trim(),
        shariahCategory: editCategory.trim() || 'Other Shariah',
        shares: nextShares,
        avgCost: Number(nextCost.toFixed(2)),
        currentPrice: Number(nextPrice.toFixed(2)),
      });
      setEditingId(null);
    } catch (err) {
      setEditErrorMsg(err instanceof Error ? err.message : 'Unable to save stock holding changes.');
    } finally {
      setSavingEdit(false);
    }
  }

  const editingHolding = useMemo(
    () => (editingId ? holdings.find((h) => h.id === editingId) ?? null : null),
    [editingId, holdings],
  );

  const editCategoryOptions = useMemo(() => {
    const base = [...SHARIAH_CATEGORIES, 'Commercial Banks', 'Other Shariah'];
    if (editCategory && !base.includes(editCategory)) {
      return [editCategory, ...base];
    }
    return base;
  }, [editCategory]);

  const parsedSharesNum = Number(shares) || 0;
  const parsedPriceNum = Number(execPrice) || 0;
  const orderValue = parsedSharesNum > 0 && parsedPriceNum > 0 ? parsedSharesNum * parsedPriceNum : 0;

  const projectedAvgCost = useMemo(() => {
    if (tradeSide !== 'BUY' || parsedSharesNum <= 0 || parsedPriceNum <= 0) return null;
    if (!heldTarget) return parsedPriceNum;
    const totalSh = heldTarget.shares + parsedSharesNum;
    return totalSh > 0
      ? (heldTarget.shares * heldTarget.avgCost + parsedSharesNum * parsedPriceNum) / totalSh
      : parsedPriceNum;
  }, [tradeSide, parsedSharesNum, parsedPriceNum, heldTarget]);

  const estimatedRealizedPnl = useMemo(() => {
    if (tradeSide !== 'SELL' || !heldTarget || parsedSharesNum <= 0 || parsedPriceNum <= 0) {
      return null;
    }
    return (parsedPriceNum - heldTarget.avgCost) * parsedSharesNum;
  }, [tradeSide, heldTarget, parsedSharesNum, parsedPriceNum]);

  const totalValue = holdings.reduce(
    (sum, h) => sum + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
    0,
  );

  const enrichedHoldings = useMemo(() => {
    return holdings.map((h, index) => {
      const quote = universeMap[h.symbol];
      const livePrice = quote?.price ?? h.currentPrice;
      const marketValue = h.shares * livePrice;
      const costBasis = h.shares * h.avgCost;
      const pnl = marketValue - costBasis;
      const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      const weightPct = totalValue > 0 ? (marketValue / totalValue) * 100 : 0;
      return {
        holding: h,
        srNo: index + 1,
        quote,
        livePrice,
        marketValue,
        pnl,
        pnlPct,
        weightPct,
      };
    });
  }, [holdings, universeMap, totalValue]);

  const filteredAndSortedHoldings = useMemo(() => {
    const minSh = Math.max(0, Number(minSharesFilter) || 0);
    const q = ledgerSearch.trim().toLowerCase();

    const filtered = enrichedHoldings.filter((row) => {
      if (minSh > 0 && row.holding.shares < minSh) return false;
      if (weightBandFilter === 'OVER_10' && row.weightPct < 10) return false;
      if (weightBandFilter === 'MID_5_10' && (row.weightPct < 5 || row.weightPct >= 10)) return false;
      if (weightBandFilter === 'UNDER_5' && row.weightPct >= 5) return false;
      if (q) {
        const hay = `${row.holding.symbol} ${row.holding.name} ${row.quote?.name ?? ''} ${row.holding.shariahCategory}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (ledgerSort === 'SR_NO') {
      sorted.sort((a, b) => a.srNo - b.srNo);
    } else if (ledgerSort === 'WEIGHT_DESC') {
      sorted.sort((a, b) => b.weightPct - a.weightPct);
    } else if (ledgerSort === 'WEIGHT_ASC') {
      sorted.sort((a, b) => a.weightPct - b.weightPct);
    } else if (ledgerSort === 'SHARES_DESC') {
      sorted.sort((a, b) => b.holding.shares - a.holding.shares);
    } else if (ledgerSort === 'SHARES_ASC') {
      sorted.sort((a, b) => a.holding.shares - b.holding.shares);
    } else if (ledgerSort === 'VALUE_DESC') {
      sorted.sort((a, b) => b.marketValue - a.marketValue);
    } else if (ledgerSort === 'PNL_DESC') {
      sorted.sort((a, b) => b.pnlPct - a.pnlPct);
    }
    return sorted;
  }, [enrichedHoldings, minSharesFilter, ledgerSearch, weightBandFilter, ledgerSort]);

  const filtersActive =
    weightBandFilter !== 'ALL' ||
    Boolean(minSharesFilter.trim()) ||
    Boolean(ledgerSearch.trim()) ||
    ledgerSort !== 'SR_NO';

  const filteredValueSum = filteredAndSortedHoldings.reduce((s, r) => s + r.marketValue, 0);

  const totalRealizedPnl = trades
    .filter((t) => t.side === 'SELL')
    .reduce((sum, t) => sum + t.realizedPnl, 0);

  return (
    <div className="space-y-6">
      {/* Buy & Sell Stock Execution Desk */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Purchase & Sell PSX Stock — {portfolioName} ({distinctCount} Distinct Stocks)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Buy shares to open or average down/up, sell shares partially or in full to realize P&L, or import from snapshot / CSV
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                data-testid="mode-buy-btn"
                onClick={() => handleSwitchSide('BUY')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tradeSide === 'BUY'
                    ? 'bg-emerald-800 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Purchase (Buy)</span>
              </button>
              <button
                type="button"
                data-testid="mode-sell-btn"
                onClick={() => handleSwitchSide('SELL')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tradeSide === 'SELL'
                    ? 'bg-rose-700 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sell Stock</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSnapModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import Snap / CSV</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleTradeSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label htmlFor="trade-symbol" className="block text-xs font-medium text-slate-700 mb-1">
                PSX Stock Ticker
              </label>
              {tradeSide === 'SELL' && holdings.length > 0 ? (
                <select
                  id="trade-symbol"
                  value={heldTarget ? heldTarget.symbol : holdings[0].symbol}
                  onChange={(e) => handleSymbolChange(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-medium uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-700"
                >
                  {holdings.map((h) => (
                    <option key={h.id} value={h.symbol}>
                      {h.symbol} ({h.shares.toLocaleString()} sh)
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    id="trade-symbol"
                    type="text"
                    list="psx-tickers-list"
                    placeholder="e.g. MEBL or custom"
                    value={symbol}
                    onChange={(e) => handleSymbolChange(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-medium uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                  <datalist id="psx-tickers-list">
                    {kmi30Universe.map((s) => (
                      <option key={s.symbol} value={s.symbol}>
                        {s.name}
                      </option>
                    ))}
                  </datalist>
                </>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="trade-shares" className="text-xs font-medium text-slate-700">
                  {tradeSide === 'BUY' ? 'Shares to Buy' : 'Shares to Sell'}
                </label>
                {tradeSide === 'SELL' && heldTarget && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    Held: {heldTarget.shares.toLocaleString()}
                  </span>
                )}
              </div>
              <input
                id="trade-shares"
                type="number"
                min="0.01"
                step="any"
                placeholder={tradeSide === 'SELL' && heldTarget ? `Max ${heldTarget.shares}` : 'e.g. 500'}
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="trade-price" className="block text-xs font-medium text-slate-700 mb-1">
                {tradeSide === 'BUY' ? 'Buy Price (PKR)' : 'Sell Price (PKR)'}
              </label>
              <input
                id="trade-price"
                type="number"
                min="0.01"
                step="any"
                placeholder={selectedUniverseStock ? String(selectedUniverseStock.price) : '215.00'}
                value={execPrice}
                onChange={(e) => setExecPrice(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="trade-date" className="block text-xs font-medium text-slate-700 mb-1">
                Trade Date
              </label>
              <input
                id="trade-date"
                type="date"
                value={tradeDate}
                onChange={(e) => setTradeDate(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            {tradeSide === 'BUY' ? (
              <div>
                <label htmlFor="trade-category" className="block text-xs font-medium text-slate-700 mb-1">
                  Shariah Category
                </label>
                <input
                  id="trade-category"
                  type="text"
                  readOnly={Boolean(selectedUniverseStock)}
                  value={selectedUniverseStock ? selectedUniverseStock.shariahCategory : customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-slate-50 text-slate-700 border border-slate-200 rounded-lg"
                />
              </div>
            ) : (
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1">
                  Quick Sell %
                </span>
                <div className="grid grid-cols-3 gap-1.5 h-10">
                  {[
                    { label: '25%', frac: 0.25 },
                    { label: '50%', frac: 0.5 },
                    { label: 'Max', frac: 1 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={!heldTarget}
                      onClick={() => {
                        if (!heldTarget) return;
                        const qty =
                          opt.frac === 1
                            ? heldTarget.shares
                            : Math.max(1, Math.floor(heldTarget.shares * opt.frac));
                        setShares(String(qty));
                      }}
                      className="text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-40"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              data-testid="submit-trade-btn"
              disabled={submitting || (tradeSide === 'SELL' && holdings.length === 0)}
              className={`h-10 px-4 text-sm font-medium text-white rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:bg-slate-300 disabled:text-slate-600 ${
                tradeSide === 'BUY'
                  ? 'bg-emerald-800 hover:bg-emerald-900'
                  : 'bg-rose-700 hover:bg-rose-800'
              }`}
            >
              {tradeSide === 'BUY' ? (
                <>
                  <TrendingUp className="w-4 h-4" aria-hidden="true" />
                  <span>{submitting ? 'Executing...' : 'Purchase Stock'}</span>
                </>
              ) : (
                <>
                  <TrendingDown className="w-4 h-4" aria-hidden="true" />
                  <span>{submitting ? 'Executing...' : 'Sell Stock'}</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex-1 min-w-[200px] max-w-md">
              <input
                id="trade-note"
                type="text"
                aria-label="Order note"
                maxLength={200}
                placeholder="Optional note (e.g. Q4 earnings accumulation, profit taking)"
                value={tradeNote}
                onChange={(e) => setTradeNote(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="text-xs font-mono tabular-nums text-slate-600 flex flex-wrap items-center gap-4">
              <span>
                Order Value:{' '}
                <strong className="text-slate-900">{formatPkr(orderValue)}</strong>
              </span>
              {tradeSide === 'BUY' && projectedAvgCost !== null && (
                <span>
                  New Avg Cost:{' '}
                  <strong className="text-emerald-800">PKR {projectedAvgCost.toFixed(2)}</strong>
                </span>
              )}
              {tradeSide === 'SELL' && heldTarget && (
                <span>
                  Avg Cost:{' '}
                  <strong className="text-slate-900">PKR {heldTarget.avgCost.toFixed(2)}</strong>
                </span>
              )}
              {tradeSide === 'SELL' && estimatedRealizedPnl !== null && (
                <span>
                  Est. Realized P&amp;L:{' '}
                  <strong
                    className={
                      estimatedRealizedPnl >= 0 ? 'text-emerald-800' : 'text-red-700'
                    }
                  >
                    {estimatedRealizedPnl >= 0 ? '+' : ''}
                    {formatPkr(estimatedRealizedPnl)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Live PSX Symbol Detection & 1D / 1Y Performance Bar */}
          {cleanSymbol.length >= 2 && (
            <div
              data-testid="live-symbol-detection-bar"
              className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              {selectedUniverseStock ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-900">
                      {selectedUniverseStock.symbol} — {selectedUniverseStock.name}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                      {selectedUniverseStock.shariahScreening.compliantStatus}
                    </span>
                    <span className="text-slate-500">
                      {selectedUniverseStock.shariahCategory}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    <span className="font-semibold text-slate-900">
                      PKR {selectedUniverseStock.price.toFixed(2)}
                    </span>
                    <span
                      className={
                        selectedUniverseStock.changePct >= 0 ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'
                      }
                    >
                      1D: {selectedUniverseStock.changePct >= 0 ? '+' : ''}
                      {selectedUniverseStock.changePct.toFixed(2)}%
                    </span>
                    {selectedUniverseStock.oneYearChangePct !== undefined && (
                      <span
                        className={
                          selectedUniverseStock.oneYearChangePct >= 0
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-700 font-medium'
                        }
                      >
                        1Y: {selectedUniverseStock.oneYearChangePct >= 0 ? '+' : ''}
                        {selectedUniverseStock.oneYearChangePct.toFixed(1)}%
                      </span>
                    )}
                    {selectedUniverseStock.ratios.peRatio > 0 && (
                      <span className="text-slate-600">
                        P/E {selectedUniverseStock.ratios.peRatio.toFixed(1)}x
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <span className="text-slate-600">
                  {lookingUpSymbol
                    ? `Detecting ${cleanSymbol} live on dps.psx.com.pk...`
                    : `Custom PSX symbol "${cleanSymbol}" — enter live price above or select from ${kmi30Universe.length} listed PSX tickers.`}
                </span>
              )}
            </div>
          )}
        </form>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Holdings Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            PSX Equity Holdings Ledger — {portfolioName}
          </h2>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-600">
            <span>
              Realized P&amp;L:{' '}
              <strong className={totalRealizedPnl >= 0 ? 'text-emerald-800' : 'text-red-700'}>
                {totalRealizedPnl >= 0 ? '+' : ''}
                {formatPkr(totalRealizedPnl)}
              </strong>
            </span>
            <span>Total Equity Value: {formatPkr(totalValue)}</span>
          </div>
        </div>

        {/* Holdings Filter & Sort Controls (Sr. No, Weight %, No. of Shares) */}
        {holdings.length > 0 && (
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span>Sort:</span>
                <select
                  data-testid="holdings-sort-select"
                  aria-label="Sort holdings by percentage, shares, or serial number"
                  value={ledgerSort}
                  onChange={(e) => setLedgerSort(e.target.value as HoldingsSortKey)}
                  className="h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                >
                  <option value="SR_NO">Sr. No (# Order)</option>
                  <option value="WEIGHT_DESC">Weight % (High → Low)</option>
                  <option value="WEIGHT_ASC">Weight % (Low → High)</option>
                  <option value="SHARES_DESC">No. of Shares (High → Low)</option>
                  <option value="SHARES_ASC">No. of Shares (Low → High)</option>
                  <option value="VALUE_DESC">Market Value (High → Low)</option>
                  <option value="PNL_DESC">P&amp;L % (Best First)</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span>Weight %:</span>
                <select
                  data-testid="holdings-weight-filter"
                  aria-label="Filter holdings by portfolio percentage weight"
                  value={weightBandFilter}
                  onChange={(e) => setWeightBandFilter(e.target.value as WeightFilterBand)}
                  className="h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                >
                  <option value="ALL">All Weights</option>
                  <option value="OVER_10">&ge; 10% Core</option>
                  <option value="MID_5_10">5% – 10% Mid</option>
                  <option value="UNDER_5">&lt; 5% Small</option>
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span>Min Shares:</span>
                <input
                  data-testid="holdings-min-shares-input"
                  type="number"
                  min="0"
                  placeholder="0"
                  aria-label="Filter minimum number of shares"
                  value={minSharesFilter}
                  onChange={(e) => setMinSharesFilter(e.target.value)}
                  className="w-20 h-8 px-2 bg-white border border-slate-300 rounded-lg text-xs font-mono tabular-nums"
                />
              </label>

              <input
                data-testid="holdings-search-input"
                type="search"
                aria-label="Search ticker or sector in holdings"
                placeholder="Filter ticker or sector..."
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                className="w-40 h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-xs"
              />
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
              <span data-testid="holdings-filtered-count">
                Showing {filteredAndSortedHoldings.length} of {holdings.length}
                {filtersActive ? ` · Filtered Value: ${formatPkr(filteredValueSum)}` : ''}
              </span>
              {filtersActive && (
                <button
                  type="button"
                  onClick={() => {
                    setLedgerSort('SR_NO');
                    setWeightBandFilter('ALL');
                    setMinSharesFilter('');
                    setLedgerSearch('');
                  }}
                  className="font-sans font-medium text-emerald-800 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        )}

        {editingHolding && (
          <div
            ref={editPanelRef}
            data-testid="edit-holding-panel"
            className="p-5 bg-emerald-50/60 border-b border-emerald-200 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Edit Stock Position — {editingHolding.symbol}
                </h3>
                <p className="text-xs text-slate-600">
                  Adjust shares, average buy cost, company name, or Shariah sector category.
                </p>
              </div>
              {universeMap[editingHolding.symbol] && (
                <button
                  type="button"
                  onClick={() =>
                    setEditCurrentPrice(universeMap[editingHolding.symbol].price.toFixed(2))
                  }
                  className="text-xs font-medium text-emerald-800 bg-white border border-emerald-200 px-3 py-1.5 rounded-lg hover:bg-emerald-50"
                >
                  Use Live PSX Price (PKR {universeMap[editingHolding.symbol].price.toFixed(2)})
                </button>
              )}
            </div>

            <form
              onSubmit={saveEdit}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
            >
              <div className="lg:col-span-2">
                <label htmlFor="edit-holding-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Company Name
                </label>
                <input
                  id="edit-holding-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-holding-category" className="block text-xs font-medium text-slate-700 mb-1">
                  Shariah Category
                </label>
                <select
                  id="edit-holding-category"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {editCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-holding-shares" className="block text-xs font-medium text-slate-700 mb-1">
                  Shares
                </label>
                <input
                  id="edit-holding-shares"
                  type="number"
                  step="any"
                  min="0.0001"
                  aria-label={`Edit shares for ${editingHolding.symbol}`}
                  value={editShares}
                  onChange={(e) => setEditShares(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-holding-avgcost" className="block text-xs font-medium text-slate-700 mb-1">
                  Avg Cost (PKR)
                </label>
                <input
                  id="edit-holding-avgcost"
                  type="number"
                  step="any"
                  min="0"
                  aria-label={`Edit avg cost for ${editingHolding.symbol}`}
                  value={editAvgCost}
                  onChange={(e) => setEditAvgCost(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="edit-holding-price" className="block text-xs font-medium text-slate-700 mb-1">
                  Price Override (PKR)
                </label>
                <input
                  id="edit-holding-price"
                  type="number"
                  step="any"
                  min="0"
                  aria-label={`Edit price for ${editingHolding.symbol}`}
                  value={editCurrentPrice}
                  onChange={(e) => setEditCurrentPrice(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-xs font-mono tabular-nums text-slate-700 flex flex-wrap items-center gap-4">
                  <span>
                    Updated Cost Basis:{' '}
                    <strong className="text-slate-900">
                      {formatPkr((Number(editShares) || 0) * (Number(editAvgCost) || 0))}
                    </strong>
                  </span>
                  <span>
                    Est. Market Value:{' '}
                    <strong className="text-slate-900">
                      {formatPkr(
                        (Number(editShares) || 0) *
                          (universeMap[editingHolding.symbol]?.price ??
                            (Number(editCurrentPrice) || 0)),
                      )}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setEditErrorMsg(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    data-testid="save-holding-edit-btn"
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

        {holdings.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Your PSX equity ledger in &ldquo;{portfolioName}&rdquo; is empty. Purchase PSX stocks above or upload a portfolio screenshot.
            </p>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
            >
              Upload Portfolio Snapshot
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm" data-testid="holdings-ledger-table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-3 text-center">Sr. No</th>
                  <th className="py-3 px-4">Symbol</th>
                  <th className="py-3 px-4">Shariah Category</th>
                  <th className="py-3 px-3 text-right">Shares</th>
                  <th className="py-3 px-3 text-right">Weight %</th>
                  <th className="py-3 px-3 text-right">Avg Cost</th>
                  <th className="py-3 px-3 text-right">Live Price</th>
                  <th className="py-3 px-3 text-right">Market Value</th>
                  <th className="py-3 px-3 text-right">P&amp;L</th>
                  <th className="py-3 px-4 text-right">Trade &amp; Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAndSortedHoldings.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 px-4 text-center text-xs text-slate-500">
                      No holdings match your active filter criteria. Click Reset above to view all {holdings.length} stocks.
                    </td>
                  </tr>
                ) : (
                  filteredAndSortedHoldings.map(({ holding: h, srNo, quote, livePrice, marketValue, pnl, pnlPct, weightPct }) => {
                    const isEditing = editingId === h.id;
                    return (
                      <tr
                        key={h.id}
                        data-testid={`holding-row-${h.symbol}`}
                        className={`transition-colors ${isEditing ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}`}
                      >
                        <td className="py-3 px-3 text-center font-mono tabular-nums text-xs text-slate-500">
                          {srNo}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{h.symbol}</div>
                          <div className="text-xs text-slate-500 truncate max-w-[170px]">
                            {quote?.name || h.name} ·{' '}
                            {quote?.shariahScreening.compliantStatus || (h.isKmi30 ? 'KMI-30' : 'PSX Listed')}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{h.shariahCategory}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {h.shares.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-emerald-800">
                          {weightPct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                          {h.avgCost.toFixed(2)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          <div>{livePrice.toFixed(2)}</div>
                          {quote && (
                            <div className="text-[11px] font-normal flex items-center justify-end gap-1.5">
                              <span
                                className={
                                  quote.changePct >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }
                              >
                                {quote.changePct >= 0 ? '+' : ''}
                                {quote.changePct.toFixed(2)}%
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatPkr(marketValue)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                            pnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {pnl >= 0 ? '+' : ''}
                          {formatPkr(pnl)} ({pnlPct >= 0 ? '+' : ''}
                          {pnlPct.toFixed(1)}%)
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Buy ${h.symbol}`}
                              onClick={() => prefillRowTrade(h, 'BUY')}
                              className="px-2 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                            >
                              Buy
                            </button>
                            <button
                              type="button"
                              aria-label={`Sell ${h.symbol}`}
                              onClick={() => prefillRowTrade(h, 'SELL')}
                              className="px-2 py-1 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100"
                            >
                              Sell
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit ${h.symbol}`}
                              data-testid={`edit-holding-${h.symbol}`}
                              onClick={() => startEdit(h)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded hover:bg-slate-200 hover:text-slate-900"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${h.symbol}`}
                              onClick={() => onDeleteHolding(h.id)}
                              className="p-1.5 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Equity Valuation & Fundamental Analytics Matrix (Moved from Dashboard for clean charts-only overview) */}
      {holdings.length > 0 && (
        <section
          data-testid="spreadsheet-analytics-table"
          aria-label="Equity Valuation Matrix"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Equity Valuation &amp; Fundamental Analytics Matrix — {portfolioName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live DPS PSX quotes, 1Y trend sparklines, capital gain, P/E, EPS, Earnings Yield %, and Market Cap
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-3">Ticker</th>
                  <th className="py-2.5 px-3">Company</th>
                  <th className="py-2.5 px-3 text-right">Price</th>
                  <th className="py-2.5 px-3 text-right">Shares</th>
                  <th className="py-2.5 px-3 text-right">Avg Cost</th>
                  <th className="py-2.5 px-3 text-center">1 Year</th>
                  <th className="py-2.5 px-3 text-right">Current Value</th>
                  <th className="py-2.5 px-3 text-right">Capital Gain</th>
                  <th className="py-2.5 px-3 text-right">% Gain</th>
                  <th className="py-2.5 px-3 text-right">P/E</th>
                  <th className="py-2.5 px-3 text-right">EPS</th>
                  <th className="py-2.5 px-3 text-right">Earn Yield</th>
                  <th className="py-2.5 px-3 text-right">MCap (B)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAndSortedHoldings.map(({ holding: h, quote, livePrice, marketValue, pnl, pnlPct }) => {
                  const pe = quote?.ratios.peRatio ?? 0;
                  const eps = quote?.ratios.eps ?? 0;
                  const earningsYieldPct = pe > 0 ? 100 / pe : 0;
                  const marketCapBln = quote?.ratios.marketCapBln ?? 0;
                  return (
                    <tr key={`matrix-${h.id}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        {h.symbol}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 truncate max-w-[160px]">
                        {quote?.name || h.name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {livePrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                        {h.shares.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {h.avgCost.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <StockSparklineSvg
                          symbol={h.symbol}
                          oneYearChangePct={quote?.oneYearChangePct ?? pnlPct}
                          changePct={quote?.changePct ?? 0}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatPkr(marketValue)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          pnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {pnl >= 0 ? '+' : ''}
                        {formatPkr(pnl)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          pnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {pe > 0 ? `${pe.toFixed(1)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {eps > 0 ? eps.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800">
                        {earningsYieldPct > 0 ? `${earningsYieldPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {marketCapBln > 0 ? marketCapBln.toFixed(1) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Purchase & Sale Trade History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Purchase &amp; Sale Trade History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Recorded buy and sell executions for {portfolioName}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {trades.length} trade{trades.length === 1 ? '' : 's'}
          </span>
        </div>

        {trades.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No buy or sell trades logged yet in &ldquo;{portfolioName}&rdquo;. Execute a purchase or sale above to record your trade audit trail.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Side</th>
                  <th className="py-3 px-4">Ticker</th>
                  <th className="py-3 px-4 text-right">Shares</th>
                  <th className="py-3 px-4 text-right">Price</th>
                  <th className="py-3 px-4 text-right">Total Amount</th>
                  <th className="py-3 px-4 text-right">Realized P&amp;L</th>
                  <th className="py-3 px-4">Note</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trades.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-slate-600">
                      {t.tradeDate}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-semibold">
                      <span
                        className={
                          t.side === 'BUY' ? 'text-emerald-800' : 'text-rose-700'
                        }
                      >
                        {t.side}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{t.symbol}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {t.shares.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {t.price.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatPkr(t.totalAmount)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        t.side === 'BUY'
                          ? 'text-slate-400'
                          : t.realizedPnl >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                      }`}
                    >
                      {t.side === 'BUY'
                        ? '—'
                        : `${t.realizedPnl >= 0 ? '+' : ''}${formatPkr(t.realizedPnl)}`}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 max-w-[180px] truncate">
                      {t.note || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete trade ${t.side} ${t.symbol}`}
                        onClick={() => onDeleteTrade(t.id)}
                        className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
