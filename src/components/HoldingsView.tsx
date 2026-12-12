import { useMemo, useState, type FormEvent } from 'react';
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

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editShares, setEditShares] = useState('');
  const [editAvgCost, setEditAvgCost] = useState('');

  const distinctCount = new Set(holdings.map((h) => h.symbol)).size;
  const cleanSymbol = symbol.trim().toUpperCase();
  const selectedUniverseStock = universeMap[cleanSymbol];
  const heldTarget = holdings.find((h) => h.symbol.toUpperCase() === cleanSymbol);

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
    setEditingId(h.id);
    setEditShares(String(h.shares));
    setEditAvgCost(String(h.avgCost));
  }

  async function saveEdit(h: PsxHolding) {
    const nextShares = Number(editShares);
    const nextCost = Number(editAvgCost);
    if (!Number.isFinite(nextShares) || nextShares <= 0 || !Number.isFinite(nextCost) || nextCost < 0) {
      setErrorMsg('Enter valid positive shares and average cost.');
      return;
    }
    await onUpdateHolding({
      ...h,
      shares: nextShares,
      avgCost: nextCost,
    });
    setEditingId(null);
  }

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
              Buy shares to open or average down/up, sell shares partially or in full to realize P&L, or import from Investify.pk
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
              <span>Import Investify.pk Snap / CSV</span>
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
                step="0.01"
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

        {holdings.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Your PSX equity ledger in &ldquo;{portfolioName}&rdquo; is empty. Purchase PSX stocks above or upload an Investify.pk screenshot.
            </p>
            <button
              type="button"
              onClick={onOpenSnapModal}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
            >
              Upload Investify Snapshot
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Symbol</th>
                  <th className="py-3 px-4">Shariah Category</th>
                  <th className="py-3 px-4 text-right">Shares</th>
                  <th className="py-3 px-4 text-right">Avg Cost</th>
                  <th className="py-3 px-4 text-right">Live Price</th>
                  <th className="py-3 px-4 text-right">Market Value</th>
                  <th className="py-3 px-4 text-right">P&amp;L</th>
                  <th className="py-3 px-4 text-right">Yield</th>
                  <th className="py-3 px-4 text-right">Trade &amp; Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {holdings.map((h) => {
                  const quote = universeMap[h.symbol];
                  const livePrice = quote?.price ?? h.currentPrice;
                  const marketValue = h.shares * livePrice;
                  const costBasis = h.shares * h.avgCost;
                  const pnl = marketValue - costBasis;
                  const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
                  const isEditing = editingId === h.id;

                  return (
                    <tr key={h.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{h.symbol}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]">
                          {h.name} · {h.isKmi30 ? 'KMI-30' : 'Screened'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{h.shariahCategory}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            aria-label={`Edit shares for ${h.symbol}`}
                            value={editShares}
                            onChange={(e) => setEditShares(e.target.value)}
                            className="w-24 px-2 py-1 text-right border border-slate-300 rounded text-xs"
                          />
                        ) : (
                          h.shares.toLocaleString()
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {isEditing ? (
                          <input
                            type="number"
                            aria-label={`Edit avg cost for ${h.symbol}`}
                            value={editAvgCost}
                            onChange={(e) => setEditAvgCost(e.target.value)}
                            className="w-24 px-2 py-1 text-right border border-slate-300 rounded text-xs"
                          />
                        ) : (
                          h.avgCost.toFixed(2)
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {livePrice.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatPkr(marketValue)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          pnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {pnl >= 0 ? '+' : ''}
                        {formatPkr(pnl)} ({pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(1)}%)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {quote ? `${quote.ratios.dividendYieldPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveEdit(h)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 rounded hover:bg-emerald-900"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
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
                              className="px-2 py-1 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 mr-1"
                            >
                              Sell
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit ${h.symbol}`}
                              onClick={() => startEdit(h)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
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
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
