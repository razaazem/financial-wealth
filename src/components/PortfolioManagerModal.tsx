import { useState, type FormEvent } from 'react';
import { Check, FolderPlus, Pencil, Trash2, X } from 'lucide-react';
import type { PortfolioAccount } from '../types/portfolio';
import { formatPkr, type PortfolioOverviewMetric } from '../utils/portfolioMath';

interface PortfolioManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activePortfolioId: string;
  portfolioMetrics: PortfolioOverviewMetric[];
  onSelectPortfolio: (portfolioId: string) => void;
  onCreatePortfolio: (name: string, description: string) => Promise<void>;
  onRenamePortfolio: (portfolio: PortfolioAccount, nextName: string, nextDescription: string) => Promise<void>;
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!isOpen) return null;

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
    setCreating(true);
    try {
      await onCreatePortfolio(trimmed, description.trim());
      setName('');
      setDescription('');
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
    setBusyId(portfolio.id);
    try {
      await onRenamePortfolio(portfolio, trimmed, editDescription.trim());
      setEditingId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to rename portfolio.');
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

  const combinedWealth = portfolioMetrics.reduce((sum, m) => sum + m.totalValue, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="portfolio-manager-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="portfolio-manager-title" className="text-lg font-semibold text-slate-900">
              Manage Multiple Portfolios
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate strategies, family accounts, or mutual fund buckets · Combined Total:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {formatPkr(combinedWealth)}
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
          <div className="text-xs font-semibold text-slate-800">Create New Portfolio</div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
            <div className="sm:col-span-2">
              <label htmlFor="new-portfolio-name" className="block text-xs font-medium text-slate-700 mb-1">
                Portfolio Name
              </label>
              <input
                id="new-portfolio-name"
                type="text"
                maxLength={80}
                placeholder="e.g. Dividend Growth"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="new-portfolio-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Strategy / Note (Optional)
              </label>
              <input
                id="new-portfolio-desc"
                type="text"
                maxLength={200}
                placeholder="e.g. High-yield KMI-30 stocks"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="h-10 px-4 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900 disabled:bg-slate-300 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{creating ? 'Creating...' : 'Create Portfolio'}</span>
            </button>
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

              return (
                <div
                  key={p.id}
                  className={`p-4 space-y-2 transition-colors ${
                    isActive ? 'bg-emerald-50/60' : 'bg-white'
                  }`}
                >
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                      <input
                        type="text"
                        aria-label={`Rename portfolio ${p.name}`}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="sm:col-span-2 h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        aria-label={`Edit description for ${p.name}`}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder="Strategy note"
                        className="sm:col-span-2 h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleSaveRename(p)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {p.name}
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
                            {formatPkr(metric.totalValue)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            PSX {formatPkr(metric.psxValue)}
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
