import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ExternalLink,
  PauseCircle,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlertType,
  DividendRecord,
  DividendStatus,
  EvaluatedAlert,
  Kmi30Stock,
  PriceAlert,
  PsxCorporateAnnouncement,
  PsxHolding,
  TaxFilerStatus,
} from '../types/portfolio';
import {
  calculateDividendTax,
  computeMonthlyDividendSeries,
  formatPkr,
  getShariahTop40Stocks,
  isShariahTop40Symbol,
} from '../utils/portfolioMath';
import { MonthlyDividendBarChart } from './PortfolioCharts';

interface DividendsAlertsViewProps {
  dividends: DividendRecord[];
  evaluatedAlerts: EvaluatedAlert[];
  holdings: PsxHolding[];
  kmi30Universe: Kmi30Stock[];
  agmNotices?: PsxCorporateAnnouncement[];
  taxFilerStatus: TaxFilerStatus;
  onChangeFilerStatus: (status: TaxFilerStatus) => void;
  onAddDividend: (record: Omit<DividendRecord, 'id' | 'ownerId'>) => Promise<void>;
  onMarkDividendReceived: (record: DividendRecord) => Promise<void>;
  onConfirmDividend: (record: DividendRecord, nextStatus: 'UPCOMING' | 'RECEIVED') => Promise<void>;
  onDismissPendingDividend: (record: DividendRecord) => Promise<void>;
  onConfirmAllPendingDividends: (nextStatus: 'UPCOMING' | 'RECEIVED') => Promise<void>;
  onDeleteDividend: (id: string) => Promise<void>;
  onAddAlert: (alert: Omit<PriceAlert, 'id' | 'ownerId'>) => Promise<void>;
  onToggleAlert: (alert: PriceAlert) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
}

const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  PRICE_ABOVE: 'Price Above (PKR)',
  PRICE_BELOW: 'Price Below (PKR)',
  YIELD_ABOVE: 'Dividend Yield >= (%)',
  HOLDING_CAP: 'Distinct Stock Cap',
};

const NOTICE_CATEGORY_BADGES: Record<
  PsxCorporateAnnouncement['category'],
  { label: string; cls: string }
> = {
  AGM: { label: 'AGM', cls: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
  EOGM: { label: 'EOGM', cls: 'bg-indigo-100 text-indigo-900 border-indigo-200' },
  BOOK_CLOSURE: { label: 'Book Closure', cls: 'bg-amber-100 text-amber-900 border-amber-200' },
  PAYOUT: { label: 'Payout', cls: 'bg-teal-100 text-teal-900 border-teal-200' },
  FINANCIAL_RESULTS: { label: 'Results', cls: 'bg-sky-100 text-sky-900 border-sky-200' },
  BOARD_MEETING: { label: 'Board Meeting', cls: 'bg-slate-100 text-slate-800 border-slate-200' },
  NOTICE: { label: 'PSX Notice', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function DividendsAlertsView({
  dividends,
  evaluatedAlerts,
  holdings,
  kmi30Universe,
  agmNotices = [],
  taxFilerStatus,
  onChangeFilerStatus,
  onAddDividend,
  onMarkDividendReceived,
  onConfirmDividend,
  onDismissPendingDividend,
  onConfirmAllPendingDividends,
  onDeleteDividend,
  onAddAlert,
  onToggleAlert,
  onDeleteAlert,
}: DividendsAlertsViewProps) {
  const shariahTop40Stocks = useMemo(
    () => getShariahTop40Stocks(kmi30Universe),
    [kmi30Universe],
  );
  const shariahTop40SymbolSet = useMemo(
    () => new Set(shariahTop40Stocks.map((s) => s.symbol)),
    [shariahTop40Stocks],
  );

  // Dividend form state
  const [divSymbol, setDivSymbol] = useState(holdings[0]?.symbol ?? 'MEBL');
  const [dps, setDps] = useState('7.00');
  const [divShares, setDivShares] = useState(String(holdings[0]?.shares ?? 500));
  const [exDate, setExDate] = useState('2026-12-20');
  const [payoutDate, setPayoutDate] = useState('2026-12-30');
  const [divStatus, setDivStatus] = useState<DividendStatus>('UPCOMING');
  const [divError, setDivError] = useState<string | null>(null);

  // Alert form state
  const [alertSymbol, setAlertSymbol] = useState(shariahTop40Stocks[0]?.symbol ?? 'MEBL');
  const [alertType, setAlertType] = useState<AlertType>('PRICE_ABOVE');
  const [threshold, setThreshold] = useState('250');
  const [note, setNote] = useState('');
  const [alertError, setAlertError] = useState<string | null>(null);
  const [noticeFilter, setNoticeFilter] = useState<'ALL' | 'AGM_EOGM' | 'BOOK_PAYOUT'>('ALL');

  const previewTax = calculateDividendTax(Number(dps) || 0, Number(divShares) || 0, taxFilerStatus);

  function handleSymbolSelect(nextSym: string) {
    setDivSymbol(nextSym);
    const held = holdings.find((h) => h.symbol === nextSym);
    if (held) {
      setDivShares(String(held.shares));
    }
  }

  async function handleAddDividendSubmit(e: FormEvent) {
    e.preventDefault();
    setDivError(null);
    const parsedDps = Number(dps);
    const parsedShares = Number(divShares);
    if (!Number.isFinite(parsedDps) || parsedDps <= 0) {
      setDivError('DPS must be greater than 0.');
      return;
    }
    if (!Number.isFinite(parsedShares) || parsedShares <= 0) {
      setDivError('Shares held must be greater than 0.');
      return;
    }
    const tax = calculateDividendTax(parsedDps, parsedShares, taxFilerStatus);
    await onAddDividend({
      symbol: divSymbol.trim().toUpperCase(),
      exDate,
      payoutDate,
      dps: parsedDps,
      sharesHeld: parsedShares,
      grossAmount: tax.grossAmount,
      whtRate: tax.whtRate,
      netAmount: tax.netAmount,
      status: divStatus,
    });
    setDps('');
  }

  async function handleAddAlertSubmit(e: FormEvent) {
    e.preventDefault();
    setAlertError(null);
    const parsedThreshold = Number(threshold);
    if (!Number.isFinite(parsedThreshold) || parsedThreshold <= 0) {
      setAlertError('Enter a valid positive threshold.');
      return;
    }
    const sym = alertType === 'HOLDING_CAP' ? 'PORTFOLIO' : alertSymbol.trim().toUpperCase();
    if (alertType !== 'HOLDING_CAP' && !isShariahTop40Symbol(sym, kmi30Universe)) {
      setAlertError('Price & yield alerts are strictly restricted to Shariah Top-40 PSX stocks.');
      return;
    }
    await onAddAlert({
      symbol: sym,
      alertType,
      threshold: parsedThreshold,
      isActive: true,
      note: note.trim() || `${ALERT_TYPE_LABELS[alertType]} ${parsedThreshold}`,
    });
    setNote('');
  }

  const filteredEvaluatedAlerts = useMemo(
    () =>
      evaluatedAlerts.filter(
        (ea) =>
          ea.alert.alertType === 'HOLDING_CAP' ||
          ea.alert.symbol === 'PORTFOLIO' ||
          shariahTop40SymbolSet.has(ea.alert.symbol.toUpperCase()),
      ),
    [evaluatedAlerts, shariahTop40SymbolSet],
  );

  const filteredAgmNotices = useMemo(() => {
    const shariahOnly = agmNotices.filter(
      (n) => n.isShariahTop40 || shariahTop40SymbolSet.has(n.symbol.toUpperCase()),
    );
    return shariahOnly.filter((n) => {
      if (noticeFilter === 'AGM_EOGM') return n.category === 'AGM' || n.category === 'EOGM';
      if (noticeFilter === 'BOOK_PAYOUT') {
        return n.category === 'BOOK_CLOSURE' || n.category === 'PAYOUT' || n.category === 'FINANCIAL_RESULTS';
      }
      return true;
    });
  }, [agmNotices, shariahTop40SymbolSet, noticeFilter]);

  const pendingConfirmationDividends = dividends.filter(
    (d) => d.status === 'PENDING_CONFIRMATION',
  );
  const confirmedDividends = dividends.filter((d) => d.status !== 'PENDING_CONFIRMATION');

  const receivedTotal = confirmedDividends
    .filter((d) => d.status === 'RECEIVED')
    .reduce((s, d) => s + d.netAmount, 0);
  const upcomingTotal = confirmedDividends
    .filter((d) => d.status === 'UPCOMING')
    .reduce((s, d) => s + d.netAmount, 0);

  const monthlyDividendSeries = useMemo(
    () => computeMonthlyDividendSeries(confirmedDividends),
    [confirmedDividends],
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: Dividend Tracker */}
      <section className="xl:col-span-7 space-y-6">
        {pendingConfirmationDividends.length > 0 && (
          <div
            data-testid="pending-dividends-queue"
            className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Auto-Detected PSX Dividends ({pendingConfirmationDividends.length}) — Confirmation Needed
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Matched against your held shares &amp; PSX payout calendar. Confirm to include in your ledger and net totals.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onConfirmAllPendingDividends('UPCOMING')}
                  className="px-2.5 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap"
                >
                  Confirm All Upcoming
                </button>
                <button
                  type="button"
                  onClick={() => onConfirmAllPendingDividends('RECEIVED')}
                  className="px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 whitespace-nowrap"
                >
                  Confirm All Received
                </button>
              </div>
            </div>

            <div className="bg-white border border-amber-200 rounded-lg divide-y divide-slate-100">
              {pendingConfirmationDividends.map((d) => (
                <div
                  key={d.id}
                  data-testid={`pending-div-${d.symbol}`}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{d.symbol}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-600">
                        DPS {d.dps.toFixed(2)} × {d.sharesHeld.toLocaleString()} sh
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      Ex: {d.exDate} · Pay: {d.payoutDate} · Net after {(d.whtRate * 100).toFixed(0)}% WHT:{' '}
                      <span className="font-semibold text-emerald-800">{formatPkr(d.netAmount)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onConfirmDividend(d, 'UPCOMING')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                      <span>Confirm Upcoming</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onConfirmDividend(d, 'RECEIVED')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm Received</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Dismiss ${d.symbol} dividend`}
                      onClick={() => onDismissPendingDividend(d)}
                      className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                      title="Dismiss suggestion"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Dividend Ledger & WHT Calculator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Received Net: <span className="font-mono tabular-nums">{formatPkr(receivedTotal)}</span> ·
                Upcoming Net: <span className="font-mono tabular-nums">{formatPkr(upcomingTotal)}</span>
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeFilerStatus('FILER')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  taxFilerStatus === 'FILER'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Filer (15% WHT)
              </button>
              <button
                type="button"
                onClick={() => onChangeFilerStatus('NON_FILER')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  taxFilerStatus === 'NON_FILER'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Non-Filer (30% WHT)
              </button>
            </div>
          </div>

          <form onSubmit={handleAddDividendSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label htmlFor="div-symbol" className="block text-xs font-medium text-slate-700 mb-1">
                Stock Ticker
              </label>
              <select
                id="div-symbol"
                value={divSymbol}
                onChange={(e) => handleSymbolSelect(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {kmi30Universe.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="div-dps" className="block text-xs font-medium text-slate-700 mb-1">
                DPS (PKR / Share)
              </label>
              <input
                id="div-dps"
                type="number"
                step="0.01"
                min="0.01"
                value={dps}
                onChange={(e) => setDps(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="div-shares" className="block text-xs font-medium text-slate-700 mb-1">
                Shares Held
              </label>
              <input
                id="div-shares"
                type="number"
                step="1"
                min="1"
                value={divShares}
                onChange={(e) => setDivShares(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="div-exdate" className="block text-xs font-medium text-slate-700 mb-1">
                Ex-Dividend Date
              </label>
              <input
                id="div-exdate"
                type="date"
                value={exDate}
                onChange={(e) => setExDate(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="div-payout" className="block text-xs font-medium text-slate-700 mb-1">
                Payout Date
              </label>
              <input
                id="div-payout"
                type="date"
                value={payoutDate}
                onChange={(e) => setPayoutDate(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="div-status" className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                id="div-status"
                value={divStatus}
                onChange={(e) => setDivStatus(e.target.value as DividendStatus)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="UPCOMING">Upcoming</option>
                <option value="RECEIVED">Received</option>
              </select>
            </div>

            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                Gross {formatPkr(previewTax.grossAmount)} · WHT{' '}
                {(previewTax.whtRate * 100).toFixed(0)}% · Net Payout{' '}
                <span className="font-semibold text-slate-900">
                  {formatPkr(previewTax.netAmount)}
                </span>
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Log Dividend</span>
              </button>
            </div>
          </form>

          {divError && (
            <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {divError}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <MonthlyDividendBarChart data={monthlyDividendSeries} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Ticker</th>
                  <th className="py-3 px-4">Ex / Payout</th>
                  <th className="py-3 px-4 text-right">DPS</th>
                  <th className="py-3 px-4 text-right">Gross</th>
                  <th className="py-3 px-4 text-right">Net Payout</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {confirmedDividends.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {d.symbol}
                      <div className="text-xs font-normal text-slate-500 font-mono tabular-nums">
                        {d.sharesHeld.toLocaleString()} sh
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-600">
                      <div>Ex: {d.exDate}</div>
                      <div>Pay: {d.payoutDate}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {d.dps.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatPkr(d.grossAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-emerald-800">
                      {formatPkr(d.netAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      {d.status === 'RECEIVED' ? (
                        <span className="text-emerald-800">Received</span>
                      ) : (
                        <span className="text-amber-700">Upcoming</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {d.status === 'UPCOMING' && (
                        <button
                          type="button"
                          onClick={() => onMarkDividendReceived(d)}
                          className="px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 rounded mr-1"
                        >
                          Mark Received
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete ${d.symbol} dividend`}
                        onClick={() => onDeleteDividend(d.id)}
                        className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Right: Shariah Top-40 Alerts Engine + Live PSX AGM & Corporate Notices */}
      <section className="xl:col-span-5 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Price &amp; Yield Alerts
                </h2>
                <span
                  data-testid="shariah-top40-alerts-badge"
                  className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                >
                  Shariah &amp; Top-40 Only ({shariahTop40Stocks.length})
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Alerts are strictly restricted to Top-40 Shariah-compliant PSX stocks on live DPS PSX quotes
              </p>
            </div>
            <Bell className="w-4 h-4 text-slate-500 shrink-0 mt-1" aria-hidden="true" />
          </div>

          <form onSubmit={handleAddAlertSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="alert-type" className="block text-xs font-medium text-slate-700 mb-1">
                  Rule Type
                </label>
                <select
                  id="alert-type"
                  value={alertType}
                  onChange={(e) => setAlertType(e.target.value as AlertType)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="PRICE_ABOVE">Price Above (PKR)</option>
                  <option value="PRICE_BELOW">Price Below (PKR)</option>
                  <option value="YIELD_ABOVE">Dividend Yield &ge; (%)</option>
                  <option value="HOLDING_CAP">Stock Count Cap</option>
                </select>
              </div>

              <div>
                <label htmlFor="alert-symbol" className="block text-xs font-medium text-slate-700 mb-1">
                  Shariah Top-40 Ticker
                </label>
                <select
                  id="alert-symbol"
                  data-testid="alert-symbol-select"
                  disabled={alertType === 'HOLDING_CAP'}
                  value={alertType === 'HOLDING_CAP' ? 'PORTFOLIO' : alertSymbol}
                  onChange={(e) => setAlertSymbol(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
                >
                  {alertType === 'HOLDING_CAP' ? (
                    <option value="PORTFOLIO">PORTFOLIO</option>
                  ) : (
                    shariahTop40Stocks.map((s) => (
                      <option key={s.symbol} value={s.symbol}>
                        {s.symbol} (PKR {s.price.toFixed(2)})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="alert-threshold" className="block text-xs font-medium text-slate-700 mb-1">
                  Threshold Value
                </label>
                <input
                  id="alert-threshold"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="alert-note" className="block text-xs font-medium text-slate-700 mb-1">
                  Note (Optional)
                </label>
                <input
                  id="alert-note"
                  type="text"
                  placeholder="e.g. Trim above target"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {alertError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {alertError}
              </p>
            )}

            <button
              type="submit"
              className="w-full h-10 px-4 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Create Shariah Top-40 Alert</span>
            </button>
          </form>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {filteredEvaluatedAlerts.map((ea) => (
            <div key={ea.alert.id} className="p-4 flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span>{ea.alert.symbol}</span>
                  <span className="text-xs font-normal text-slate-500">
                    · {ALERT_TYPE_LABELS[ea.alert.alertType]}
                  </span>
                </div>
                <p
                  className={`text-xs font-medium ${
                    ea.triggered
                      ? 'text-amber-800'
                      : ea.alert.isActive
                        ? 'text-emerald-800'
                        : 'text-slate-500'
                  }`}
                >
                  {ea.triggered ? 'Triggered: ' : ea.alert.isActive ? 'Watching: ' : 'Paused: '}
                  {ea.reason}
                </p>
                {ea.alert.note && (
                  <p className="text-xs text-slate-500 truncate">{ea.alert.note}</p>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`${ea.alert.isActive ? 'Pause' : 'Activate'} ${ea.alert.symbol} alert`}
                  onClick={() => onToggleAlert(ea.alert)}
                  className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                >
                  {ea.alert.isActive ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <PauseCircle className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${ea.alert.symbol} alert`}
                  onClick={() => onDeleteAlert(ea.alert.id)}
                  className="p-2 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Live PSX AGM, Book Closure & Corporate Notices (Shariah Top-40 Only) */}
        <div
          data-testid="psx-agm-notices-panel"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="p-5 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <CalendarDays className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    PSX AGM, Book Closure &amp; Corporate Alerts
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Filtered to Shariah Top-40 companies via DPS PSX Announcements &amp; Payouts
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <a
                  href="https://dps.psx.com.pk/announcements"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100"
                >
                  <span>PSX AGM / Notices</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
                <a
                  href="https://dps.psx.com.pk/payouts"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
                >
                  <span>Payouts</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
                <a
                  href="https://www.mufap.com.pk/industry-statistics.php"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100"
                >
                  <span>MUFAP FMR</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  ['ALL', 'All Shariah Top-40'],
                  ['AGM_EOGM', 'AGM / EOGM'],
                  ['BOOK_PAYOUT', 'Book Closure & Payouts'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setNoticeFilter(key)}
                  className={`px-2.5 py-1 font-medium rounded-md border transition-colors ${
                    noticeFilter === key
                      ? 'bg-emerald-800 text-white border-emerald-800'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {filteredAgmNotices.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                No announcements matched this filter right now. Open PSX AGM / Notices above for live company circulars.
              </div>
            ) : (
              filteredAgmNotices.slice(0, 12).map((n) => {
                const badge = NOTICE_CATEGORY_BADGES[n.category] ?? NOTICE_CATEGORY_BADGES.NOTICE;
                return (
                  <div key={n.id} className="p-3.5 hover:bg-slate-50 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{n.symbol}</span>
                        <span className={`text-[10.5px] font-medium px-1.5 py-0.5 rounded border ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{n.date}</span>
                      </div>
                      <p className="text-slate-700 leading-snug">{n.title}</p>
                    </div>
                    <a
                      href={n.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline shrink-0 whitespace-nowrap"
                    >
                      <span>PSX</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
