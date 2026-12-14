import type { User } from 'firebase/auth';
import {
  CloudUpload,
  FolderPlus,
  Landmark,
  Link2,
  LogIn,
  LogOut,
  RefreshCw,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { formatPkr, type PortfolioOverviewMetric } from '../utils/portfolioMath';

interface LinkAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  syncingCloud: boolean;
  syncingMarket: boolean;
  portfolioMetrics: PortfolioOverviewMetric[];
  mufapFundCount: number;
  psxSymbolCount: number;
  onGoogleSignInOrSwitch: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSyncLocalToCloud: () => Promise<void>;
  onOpenPortfolioManager: () => void;
  onOpenSnapImport: () => void;
  onNavigateToFunds: () => void;
  onNavigateToLoans: () => void;
  onSyncMarketNow: () => Promise<void>;
}

export function LinkAccountModal({
  isOpen,
  onClose,
  user,
  syncingCloud,
  syncingMarket,
  portfolioMetrics,
  mufapFundCount,
  psxSymbolCount,
  onGoogleSignInOrSwitch,
  onGoogleSignOut,
  onSyncLocalToCloud,
  onOpenPortfolioManager,
  onOpenSnapImport,
  onNavigateToFunds,
  onNavigateToLoans,
  onSyncMarketNow,
}: LinkAccountModalProps) {
  if (!isOpen) return null;

  const totalCombined = portfolioMetrics.reduce((s, m) => s + m.totalValueWithCash, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-account-modal-title"
      data-testid="link-account-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-emerald-800" aria-hidden="true" />
              <h2 id="link-account-modal-title" className="text-lg font-semibold text-slate-900">
                Link Account &amp; Cloud Sync Hub
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect any Google Cloud account, link multiple PSX / Mutual Fund / VPS accounts, or import statements
            </p>
          </div>
          <button
            type="button"
            aria-label="Close link account hub"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 1. Google Cloud Account Sync */}
        <section className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {user ? (
                <UserCheck className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
              ) : (
                <LogIn className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {user
                    ? `Connected: ${user.email || user.displayName || 'Google Account'}`
                    : 'Google Cloud Sync (Not Signed In)'}
                </div>
                <div className="text-xs text-slate-500">
                  {user
                    ? 'Real-time cloud sync is active across all your linked portfolios, loans & settings'
                    : 'Sign in with any Google account to sync your portfolios across devices'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="modal-google-auth-btn"
                onClick={onGoogleSignInOrSwitch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-lg hover:bg-emerald-900"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{user ? 'Switch Google Account' : 'Connect Google Account'}</span>
              </button>
              {user && (
                <>
                  <button
                    type="button"
                    disabled={syncingCloud}
                    onClick={onSyncLocalToCloud}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{syncingCloud ? 'Pushing...' : 'Push Browser Data'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onGoogleSignOut}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* 2. Quick Account Linking Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPortfolioManager();
            }}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <FolderPlus className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                <span>Brokerage / CDC Portfolios</span>
              </span>
              <span className="text-xs font-mono text-emerald-800 font-semibold">
                {portfolioMetrics.length} linked
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Add or manage Long-Term, Trading / Swing, Dividend, or Retirement accounts (Total{' '}
              {formatPkr(totalCombined)})
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigateToFunds();
            }}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Landmark className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>MUFAP Mutual &amp; VPS Funds</span>
              </span>
              <span className="text-xs font-mono text-teal-800 font-semibold">
                {mufapFundCount} live
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Connect any AMC mutual fund or voluntary pension fund with automatic MUFAP NAV updates
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSnapImport();
            }}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Upload className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Import Portfolio Snapshot / CSV</span>
            </div>
            <p className="text-xs text-slate-600">
              Upload a holdings screenshot or CSV export to bulk-link PSX equities and funds
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigateToLoans();
            }}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Link2 className="w-4 h-4 text-indigo-700" aria-hidden="true" />
              <span>Bank Reserves, PF &amp; Loans</span>
            </div>
            <p className="text-xs text-slate-600">
              Link bank emergency cash, employer provident fund, and personal loans given or borrowed
            </p>
          </button>
        </div>

        {/* 3. Live Market Feed Footer */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-600 font-mono tabular-nums">
            Live Feeds: {psxSymbolCount} PSX Symbols · {mufapFundCount} MUFAP Funds
          </span>
          <button
            type="button"
            disabled={syncingMarket}
            onClick={onSyncMarketNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncingMarket ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{syncingMarket ? 'Syncing Live Feeds...' : 'Sync PSX & MUFAP Now'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
