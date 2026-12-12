import { useState, type FormEvent } from 'react';
import { Check, FolderPlus, Pencil, Trash2, X } from 'lucide-react';
import type { PortfolioAccount, PortfolioStrategyType } from '../types/portfolio';
import {
  computeConsolidatedPortfolioTotals,
  formatPkr,
  type PortfolioOverviewMetric,
} from '../utils/portfolioMath';

export const STRATEGY_TYPE_LABELS: Record<PortfolioStrategyType, string> = {
  LONG_TERM: 'Long-Term Investment',
  TRADING_SWING: 'Trading / Swing',
  DIVIDEND_INCOME: 'Dividend Income',
  RETIREMENT: 'Retirement & Pension',
};

export const STRATEGY_BADGE_CLASSES: Record<PortfolioStrategyType, string> = {
  LONG_TERM: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  TRADING_SWING: 'bg-amber-50 text-amber-800 border-amber-200',
  DIVIDEND_INCOME: 'bg-sky-50 text-sky-800 border-sky-200',
  RETIREMENT: 'bg-indigo-50 text-indigo-800 border-indigo-200',
};

interface PortfolioManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activePortfolioId: string;
  portfolioMetrics: PortfolioOverviewMetric[];
  onSelectPortfolio: (portfolioId: string) => void;
  onCreatePortfolio: (
    name: string,
    description: string,
    strategyType: PortfolioStrategyType,
    freeCash: number,
  ) => Promise<void>;
  onRenamePortfolio: (
    portfolio: PortfolioAccount,
    nextName: string,
    nextDescription: string,
    nextStrategyType: PortfolioStrategyType,
    nextFreeCash: number,
  ) => Promise<void>;
  onDeletePortfolio: (portfolioId: string) => Promise<void>;
}

export function PortfolioManagerModal({
  isOpen,
  onClose,
  activePortfolioId,
  portfolioMetrics,
  onSelectPortfolio,
  onCreatePortfolio,
  onRenamePortfolio,
  onDeletePortfolio,
}: PortfolioManagerModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [strategyType, setStrategyType] = useState<PortfolioStrategyType>('LONG_TERM');
  const [freeCashInput, setFreeCashInput] = useState('0');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStrategyType, setEditStrategyType] = useState<PortfolioStrategyType>('LONG_TERM');
  const [editFreeCashInput, setEditFreeCashInput] = useState('0');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!isOpen) return null;

  const consolidated = computeConsolidatedPortfolioTotals(portfolioMetrics);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a portfolio name.');
      return;
    }
    if (trimmed.length > 80) {
      setErrorMsg('Portfolio name must be 80 characters or fewer.');
      return;
    }
    const parsedCash = Math.max(0, Number(freeCashInput) || 0);
    setCreating(true);
    try {
      await onCreatePortfolio(trimmed, description.trim(), strategyType, parsedCash);
      setName('');
      setDescription('');
      setStrategyType('LONG_TERM');
      setFreeCashInput('0');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create portfolio.');
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRename(portfolio: PortfolioAccount) {
    setErrorMsg(null);
    const trimmed = editName.trim();
    if (!trimmed) {
      setErrorMsg('Portfolio name cannot be empty.');
      return;
    }
    const parsedCash = Math.max(0, Number(editFreeCashInput) || 0);
    setBusyId(portfolio.id);
    try {
      await onRenamePortfolio(
        portfolio,
        trimmed,
        editDescription.trim(),
        editStrategyType,
        parsedCash,
      );
      setEditingId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update portfolio.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete(portfolioId: string) {
    setErrorMsg(null);
    setBusyId(portfolioId);
    try {
      await onDeletePortfolio(portfolioId);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete portfolio.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="portfolio-manager-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="portfolio-manager-title" className="text-lg font-semibold text-slate-900">
              Manage Portfolios &amp; Free Cash
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate Long-Term Investment, Trading / Swing, and Retirement accounts · Combined Wealth:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {formatPkr(consolidated.totalWealthAllPortfolios)}
              </span>{' '}
              · Full Free Cash:{' '}
              <span className="font-mono tabular-nums font-semibold text-emerald-800">
                {formatPkr(consolidated.totalFreeCashAllPortfolios)}
              </span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close portfolio manager"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Create New Portfolio Form */}
        <form
          onSubmit={handleCreateSubmit}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-slate-800">Create New Portfolio Account</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div className="lg:col-span-2">
              <label
                htmlFor="new-portfolio-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Portfolio Name
              </label>
              <input
                id="new-portfolio-name"
                type="text"
                maxLength={80}
                placeholder="e.g. Swing Momentum"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label
                htmlFor="new-portfolio-strategy"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Account Type
              </label>
              <select
                id="new-portfolio-strategy"
                value={strategyType}
                onChange={(e) => setStrategyType(e.target.value as PortfolioStrategyType)}
                className="w-full h-10 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                <option value="LONG_TERM">Long-Term Investment</option>
                <option value="TRADING_SWING">Trading / Swing</option>
                <option value="DIVIDEND_INCOME">Dividend Income</option>
                <option value="RETIREMENT">Retirement &amp; Pension</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="new-portfolio-cash"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Free Cash (PKR)
              </label>
              <input
                id="new-portfolio-cash"
                type="number"
                min="0"
                step="1000"
                value={freeCashInput}
                onChange={(e) => setFreeCashInput(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-2 flex gap-2 items-end">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="new-portfolio-desc"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Note (Optional)
                </label>
                <input
                  id="new-portfolio-desc"
                  type="text"
                  maxLength={200}
                  placeholder="Strategy goal"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={creating}
                className="h-10 px-4 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:bg-slate-300 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{creating ? 'Creating...' : 'Create'}</span>
              </button>
            </div>
          </div>
        </form>

        {errorMsg && (
          <p
            role="alert"
            className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
          >
            {errorMsg}
          </p>
        )}

        {/* Portfolios List */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">
            Your Portfolios ({portfolioMetrics.length})
          </div>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {portfolioMetrics.map((metric) => {
              const p = metric.portfolio;
              const isActive = p.id === activePortfolioId;
              const isEditing = editingId === p.id;
              const isConfirmingDelete = confirmDeleteId === p.id;
              const canDelete = portfolioMetrics.length > 1;
              const st = metric.strategyType;

              return (
                <div
                  key={p.id}
                  className={`p-4 space-y-2 transition-colors ${
                    isActive ? 'bg-emerald-50/50' : 'bg-white'
                  }`}
                >
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Name
                        </label>
                        <input
                          type="text"
                          aria-label={`Rename portfolio ${p.name}`}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Strategy
                        </label>
                        <select
                          aria-label={`Edit strategy for ${p.name}`}
                          value={editStrategyType}
                          onChange={(e) =>
                            setEditStrategyType(e.target.value as PortfolioStrategyType)
                          }
                          className="w-full h-9 px-2 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          <option value="LONG_TERM">Long-Term Investment</option>
                          <option value="TRADING_SWING">Trading / Swing</option>
                          <option value="DIVIDEND_INCOME">Dividend Income</option>
                          <option value="RETIREMENT">Retirement &amp; Pension</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Free Cash (PKR)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          aria-label={`Edit free cash for ${p.name}`}
                          value={editFreeCashInput}
                          onChange={(e) => setEditFreeCashInput(e.target.value)}
                          className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                        <input
                          type="text"
                          aria-label={`Edit description for ${p.name}`}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="Strategy note"
                          className="flex-1 min-w-0 h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleSaveRename(p)}
                          className="px-3 h-9 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 shrink-0"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2 h-9 text-xs font-medium text-slate-600 hover:text-slate-900 shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {p.name}
                          </span>
                          <span
                            className={`text-[11px] font-medium border px-2 py-0.5 rounded ${STRATEGY_BADGE_CLASSES[st]}`}
                          >
                            {STRATEGY_TYPE_LABELS[st]}
                          </span>
                          {isActive && (
                            <span className="text-[11px] font-medium text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {p.description || 'Shariah PSX & MUFAP portfolio'} ·{' '}
                          <span className="font-mono tabular-nums">
                            {metric.stockCount} stocks · {metric.fundCount} funds
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right mr-2 font-mono tabular-nums">
                          <div className="text-sm font-semibold text-slate-900">
                            {formatPkr(metric.totalValueWithCash)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            PSX {formatPkr(metric.psxValue)} · Cash{' '}
                            <span className="text-emerald-800 font-medium">
                              {formatPkr(metric.freeCash)}
                            </span>
                          </div>
                        </div>

                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPortfolio(p.id);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-50"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open</span>
                          </button>
                        )}

                        <button
                          type="button"
                          aria-label={`Edit portfolio ${p.name}`}
                          onClick={() => {
                            setEditingId(p.id);
                            setEditName(p.name);
                            setEditDescription(p.description);
                            setEditStrategyType(metric.strategyType);
                            setEditFreeCashInput(String(metric.freeCash));
                            setConfirmDeleteId(null);
                          }}
                          className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          disabled={!canDelete}
                          aria-label={`Delete portfolio ${p.name}`}
                          title={
                            canDelete
                              ? `Delete ${p.name}`
                              : 'Create another portfolio before deleting your last remaining portfolio'
                          }
                          onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : p.id)}
                          className="p-2 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {isConfirmingDelete && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-red-200 bg-red-50/70 -mx-4 -mb-4 px-4 py-3 text-xs">
                      <span className="text-red-900 font-medium">
                        Delete &ldquo;{p.name}&rdquo; along with {metric.stockCount} stocks and{' '}
                        {metric.fundCount} fund accounts?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleConfirmDelete(p.id)}
                          className="px-3 py-1.5 font-medium text-white bg-red-700 rounded-lg hover:bg-red-800"
                        >
                          {busyId === p.id ? 'Deleting...' : 'Confirm Delete Portfolio'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 font-medium text-slate-700 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
