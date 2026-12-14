import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  BadgeDollarSign,
  CheckCircle2,
  Coins,
  ExternalLink,
  Fuel,
  Gauge,
  Globe2,
  Landmark,
  Megaphone,
  Search,
  ShieldCheck,
  Ticket,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  Kmi30Stock,
  MarketOverviewData,
  PsxCorporateAnnouncement,
  PsxIndexQuote,
} from '../types/portfolio';
import { formatPkr } from '../utils/portfolioMath';

export type MarketsSection =
  | 'STOCKS'
  | 'INDICES'
  | 'ANNOUNCEMENTS'
  | 'FEAR_GREED'
  | 'FIPI_LIPI'
  | 'SHARIAH'
  | 'COMMODITIES'
  | 'FOREX'
  | 'PRIZE_BONDS';

interface MarketsHubViewProps {
  stocks: Kmi30Stock[];
  indices: PsxIndexQuote[];
  agmNotices: PsxCorporateAnnouncement[];
  marketOverview: MarketOverviewData | null;
  initialSection?: MarketsSection;
  onSelectStockSymbol: (symbol: string) => void;
}

const SECTION_TABS: { id: MarketsSection; label: string }[] = [
  { id: 'STOCKS', label: 'Stocks' },
  { id: 'INDICES', label: 'Indices' },
  { id: 'ANNOUNCEMENTS', label: 'Shariah Announcements' },
  { id: 'FEAR_GREED', label: 'Fear & Greed' },
  { id: 'FIPI_LIPI', label: 'FIPI / LIPI' },
  { id: 'SHARIAH', label: 'Shariah Stocks' },
  { id: 'COMMODITIES', label: 'Commodities & Fuel' },
  { id: 'PRIZE_BONDS', label: 'Prize Bonds' },
  { id: 'FOREX', label: 'Currencies & Converter' },
];

export function MarketsHubView({
  stocks,
  indices,
  agmNotices,
  marketOverview,
  initialSection = 'STOCKS',
  onSelectStockSymbol,
}: MarketsHubViewProps) {
  const [activeSection, setActiveSection] = useState<MarketsSection>(initialSection);
  const [stockSearch, setStockSearch] = useState('');
  const [showAllCurrencies, setShowAllCurrencies] = useState(false);

  // Currency Converter state
  const [convAmount, setConvAmount] = useState('1000');
  const [convCurrency, setConvCurrency] = useState('USD');
  const [convDirection, setConvDirection] = useState<'TO_PKR' | 'FROM_PKR'>('TO_PKR');

  // Prize bond checker state
  const [bondQuery, setBondQuery] = useState('');
  const [bondDenom, setBondDenom] = useState('ALL');

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const filteredStocks = useMemo(() => {
    const q = stockSearch.trim().toUpperCase();
    const list =
      activeSection === 'SHARIAH'
        ? stocks.filter((s) => s.indexMembership === 'KMI_30' || s.indexMembership === 'KMI_ALL_SHARE' || s.shariahCategory !== 'Conventional Equity')
        : stocks;
    if (!q) return list.slice(0, 60);
    return list
      .filter(
        (s) =>
          s.symbol.includes(q) ||
          s.name.toUpperCase().includes(q) ||
          s.sector.toUpperCase().includes(q),
      )
      .slice(0, 60);
  }, [stocks, stockSearch, activeSection]);

  const featuredCurrencies = useMemo(
    () => (marketOverview?.forexRates ?? []).filter((r) => r.isFeatured),
    [marketOverview],
  );

  const extraCurrencies = useMemo(
    () => (marketOverview?.forexRates ?? []).filter((r) => !r.isFeatured),
    [marketOverview],
  );

  const activeCurrencyQuote = useMemo(
    () =>
      (marketOverview?.forexRates ?? []).find((c) => c.code === convCurrency) ??
      marketOverview?.forexRates?.[0],
    [marketOverview, convCurrency],
  );

  const convertedOutput = useMemo(() => {
    const amt = Math.max(0, Number(convAmount) || 0);
    const rate = activeCurrencyQuote?.sellPkr || 279;
    if (convDirection === 'TO_PKR') {
      return {
        primary: formatPkr(amt * rate),
        sub: `1 ${activeCurrencyQuote?.code ?? 'USD'} = PKR ${rate.toFixed(2)} (Sell) / PKR ${(activeCurrencyQuote?.buyPkr ?? rate).toFixed(2)} (Buy)`,
      };
    }
    return {
      primary: `${(amt / rate).toFixed(2)} ${activeCurrencyQuote?.code ?? 'USD'}`,
      sub: `Using open-market rate PKR ${rate.toFixed(2)} per ${activeCurrencyQuote?.code ?? 'USD'}`,
    };
  }, [convAmount, convDirection, activeCurrencyQuote]);

  const prizeBondCheckResult = useMemo(() => {
    const bonds = marketOverview?.prizeBonds ?? [];
    const cleaned = bondQuery.trim().replace(/[^0-9]/g, '');
    const filtered =
      bondDenom === 'ALL'
        ? bonds
        : bonds.filter((b) => String(b.denomination) === bondDenom);
    if (!cleaned) {
      return { matched: [], hasQuery: false, rows: filtered };
    }
    const matched = filtered.filter((b) =>
      b.winningNumberSample.includes(cleaned),
    );
    return { matched, hasQuery: true, rows: filtered };
  }, [marketOverview, bondQuery, bondDenom]);

  const fearScore = marketOverview?.fearGreedScore ?? 60;
  const fearLabel = marketOverview?.fearGreedLabel ?? 'Greed';

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                <Globe2 className="w-3.5 h-3.5" /> Live Pakistan Markets Hub
              </span>
              {marketOverview && (
                <span className="text-xs font-mono-num text-slate-500">
                  Updated {new Date(marketOverview.updatedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1.5">
              PSX Equities, Macro Sentiment, Commodities, Prize Bonds & FX
            </h2>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono-num">
            {indices.slice(0, 2).map((idx) => (
              <div
                key={idx.code}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              >
                <span className="text-slate-500 font-semibold mr-2">{idx.code}</span>
                <span className="font-bold text-slate-900">
                  {idx.points.toLocaleString('en-PK', { maximumFractionDigits: 2 })}
                </span>
                <span
                  className={`ml-1.5 font-semibold ${
                    idx.changePct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {idx.changePct >= 0 ? '+' : ''}
                  {idx.changePct.toFixed(2)}%
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeSection === tab.id
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION: STOCKS & SHARIAH STOCKS */}
      {(activeSection === 'STOCKS' || activeSection === 'SHARIAH') && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                {activeSection === 'SHARIAH' ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-emerald-700" /> Shariah Compliant PSX Stocks (KMI-30 & KMI All-Share)
                  </>
                ) : (
                  <>
                    <Activity className="w-4 h-4 text-emerald-700" /> Live PSX Equity Market Watch ({stocks.length} Scrips)
                  </>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                Click any ticker to open full Shariah compliance & valuation ratios in Screener.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search symbol or sector..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Symbol</th>
                  <th className="py-2.5 px-3">Sector</th>
                  <th className="py-2.5 px-3 text-right">Live Price</th>
                  <th className="py-2.5 px-3 text-right">1D %</th>
                  <th className="py-2.5 px-3 text-right">Volume</th>
                  <th className="py-2.5 px-3 text-right">P/E</th>
                  <th className="py-2.5 px-3 text-right">Div Yield</th>
                  <th className="py-2.5 px-4 text-right">Index / Shariah</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStocks.map((s) => (
                  <tr
                    key={s.symbol}
                    onClick={() => onSelectStockSymbol(s.symbol)}
                    className="hover:bg-emerald-50/40 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-4">
                      <span className="font-bold text-slate-900">{s.symbol}</span>
                      <span className="block text-[11px] text-slate-500 truncate max-w-[180px]">
                        {s.name}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{s.sector}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                      PKR {s.price.toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-num font-semibold ${
                        s.changePct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {s.changePct >= 0 ? '+' : ''}
                      {s.changePct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                      {s.volume.toLocaleString('en-PK')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                      {s.ratios.peRatio > 0 ? `${s.ratios.peRatio.toFixed(1)}x` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700 font-semibold">
                      {s.ratios.dividendYieldPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold text-[11px]">
                        {s.shariahScreening.compliantStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: INDICES */}
      {activeSection === 'INDICES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {indices.map((idx) => (
            <div
              key={idx.code}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2.5 py-1 rounded bg-slate-100 text-slate-800 font-mono-num">
                  {idx.code}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold font-mono-num ${
                    idx.changePct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {idx.changePct >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  {idx.changePct >= 0 ? '+' : ''}
                  {idx.changePct.toFixed(2)}%
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-700">{idx.name}</p>
              <p className="text-2xl font-bold font-mono-num text-slate-900">
                {idx.points.toLocaleString('en-PK', { maximumFractionDigits: 2 })}
              </p>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Fiscal YTD Return</span>
                <span className="font-mono-num font-bold text-emerald-700">
                  {idx.ytdReturnPct >= 0 ? '+' : ''}
                  {idx.ytdReturnPct.toFixed(2)}%
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION: ANNOUNCEMENTS */}
      {activeSection === 'ANNOUNCEMENTS' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-emerald-700" /> Shariah Top-40 Corporate Filings, AGM & Book Closures
            </h3>
            <p className="text-xs text-slate-500">
              Filtered strictly to PSX Shariah Top-40 / KMI constituents from PSX corporate announcements.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {agmNotices.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">
                No Shariah Top-40 corporate announcements currently cached. Click Refresh Live to sync PSX filings.
              </p>
            ) : (
              agmNotices.map((n) => (
                <div
                  key={n.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectStockSymbol(n.symbol)}
                        className="font-bold text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                      >
                        {n.symbol}
                      </button>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {n.category}
                      </span>
                      <span className="text-xs font-mono-num text-slate-500">{n.date}</span>
                    </div>
                    <p className="text-xs font-medium text-slate-800">{n.title}</p>
                  </div>
                  {n.url && (
                    <a
                      href={n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900 shrink-0"
                    >
                      DPS Filing <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SECTION: FEAR & GREED */}
      {activeSection === 'FEAR_GREED' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col items-center text-center justify-center space-y-4">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
              <Gauge className="w-4 h-4 text-emerald-700" /> PSX Sentiment Gauge
            </div>
            <div className="relative w-44 h-44 rounded-full border-[12px] border-slate-100 flex flex-col items-center justify-center">
              <span
                className={`text-4xl font-extrabold font-mono-num ${
                  fearScore >= 60
                    ? 'text-emerald-700'
                    : fearScore <= 40
                      ? 'text-rose-700'
                      : 'text-amber-700'
                }`}
              >
                {fearScore}
              </span>
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide mt-1">
                {fearLabel}
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-600 relative">
              <div
                className="w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                style={{ left: `${Math.max(2, Math.min(98, fearScore))}%` }}
              />
            </div>
            <div className="w-full flex justify-between text-[10px] font-semibold uppercase text-slate-500">
              <span>0 Extreme Fear</span>
              <span>50 Neutral</span>
              <span>100 Extreme Greed</span>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Live Market Mood Drivers (Computed from PSX Market Breadth)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Index Momentum
                </p>
                <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
                  {(marketOverview?.fearGreedDrivers.momentumPct ?? 0) >= 0 ? '+' : ''}
                  {(marketOverview?.fearGreedDrivers.momentumPct ?? 0).toFixed(2)}%
                </p>
                <p className="text-[11px] text-slate-500 mt-1">KMI-30 / KSE-100 session drift</p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Advancing Breadth
                </p>
                <p className="text-xl font-bold font-mono-num text-emerald-700 mt-1">
                  {(marketOverview?.fearGreedDrivers.breadthPct ?? 55).toFixed(1)}%
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Share of tracked scrips positive</p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Participation Ratio
                </p>
                <p className="text-xl font-bold font-mono-num text-slate-900 mt-1">
                  {(marketOverview?.fearGreedDrivers.volumeRatio ?? 1).toFixed(2)}x
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Session liquidity multiple</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              When sentiment drops into <strong>Fear / Extreme Fear</strong> (&lt;35), disciplined SIP allocations into Shariah dividend leaders historically capture stronger long-term yields; readings above <strong>80</strong> signal elevated short-term euphoria.
            </p>
          </div>
        </div>
      )}

      {/* SECTION: FIPI / LIPI */}
      {activeSection === 'FIPI_LIPI' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
              <p className="text-xs font-semibold uppercase text-slate-500">
                FIPI Net Flow (Foreign Investors)
              </p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1 ${
                  (marketOverview?.fipiNetMlnUsd ?? 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {(marketOverview?.fipiNetMlnUsd ?? 0) >= 0 ? '+' : ''}
                USD {(marketOverview?.fipiNetMlnUsd ?? 0).toFixed(2)}M
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
              <p className="text-xs font-semibold uppercase text-slate-500">
                LIPI Net Flow (Local Participants)
              </p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1 ${
                  (marketOverview?.lipiNetMlnUsd ?? 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {(marketOverview?.lipiNetMlnUsd ?? 0) >= 0 ? '+' : ''}
                USD {(marketOverview?.lipiNetMlnUsd ?? 0).toFixed(2)}M
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Investor Category</th>
                  <th className="py-3 px-4 text-right">Gross Buy (USD M)</th>
                  <th className="py-3 px-4 text-right">Gross Sell (USD M)</th>
                  <th className="py-3 px-4 text-right">Net Flow (USD M)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(marketOverview?.fipiLipiGroups ?? []).map((g) => (
                  <tr key={g.clientType} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      {g.clientType}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700">
                      ${g.grossBuyMlnUsd.toFixed(2)}M
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-rose-700">
                      ${g.grossSellMlnUsd.toFixed(2)}M
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono-num font-bold ${
                        g.netMlnUsd >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {g.netMlnUsd >= 0 ? '+' : ''}
                      ${g.netMlnUsd.toFixed(2)}M
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: COMMODITIES & FUEL */}
      {activeSection === 'COMMODITIES' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(marketOverview?.commodities ?? []).map((item) => (
            <div
              key={item.id}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  {item.id.includes('PETROL') || item.id.includes('DIESEL') ? (
                    <Fuel className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Coins className="w-4 h-4 text-amber-600" />
                  )}
                  {item.label}
                </span>
                <span
                  className={`text-xs font-mono-num font-bold ${
                    item.changePct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {item.changePct >= 0 ? '+' : ''}
                  {item.changePct.toFixed(2)}%
                </span>
              </div>
              <p className="text-2xl font-bold font-mono-num text-slate-900">
                {item.currency === 'PKR'
                  ? formatPkr(item.price)
                  : `USD ${item.price.toFixed(2)}`}
              </p>
              <p className="text-[11px] text-slate-500">
                {item.unit} · {item.sourceLabel}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* SECTION: PRIZE BONDS */}
      {activeSection === 'PRIZE_BONDS' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-emerald-700" /> Pakistan Prize Bond Draw List & Bond Checker
                </h3>
                <p className="text-xs text-slate-500">
                  Enter a 6-digit prize bond serial number to check against published winning serials.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={bondDenom}
                  onChange={(e) => setBondDenom(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">All Denominations</option>
                  <option value="100">PKR 100</option>
                  <option value="200">PKR 200</option>
                  <option value="750">PKR 750</option>
                  <option value="1500">PKR 1,500</option>
                  <option value="25000">PKR 25,000 Premium</option>
                  <option value="40000">PKR 40,000 Premium</option>
                </select>
                <input
                  type="text"
                  value={bondQuery}
                  onChange={(e) => setBondQuery(e.target.value)}
                  placeholder="Enter bond # (e.g. 429148)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num w-52 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {prizeBondCheckResult.hasQuery && (
              <div
                className={`p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                  prizeBondCheckResult.matched.length > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {prizeBondCheckResult.matched.length > 0
                  ? `Match found on PKR ${prizeBondCheckResult.matched
                      .map((m) => m.denomination.toLocaleString())
                      .join(', ')} first-prize reference serial!`
                  : `No first-prize match for serial "${bondQuery.trim()}" in the displayed schedule.`}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Denomination</th>
                  <th className="py-3 px-4">Last Draw</th>
                  <th className="py-3 px-4">Next Draw</th>
                  <th className="py-3 px-4">City</th>
                  <th className="py-3 px-4 text-right">1st Prize</th>
                  <th className="py-3 px-4 text-right">Sample 1st Serial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {prizeBondCheckResult.rows.map((b) => (
                  <tr key={b.denomination} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-slate-900 font-mono-num">
                      PKR {b.denomination.toLocaleString('en-PK')}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">
                      {b.lastDrawDate}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-emerald-700 font-semibold">
                      {b.nextDrawDate}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{b.city}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                      {formatPkr(b.firstPrizePkr)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-700">
                      {b.winningNumberSample}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: FOREX & CONVERTER */}
      {activeSection === 'FOREX' && (
        <div className="space-y-6">
          {/* Interactive PKR Converter */}
          <div className="bg-white border border-emerald-200 rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <BadgeDollarSign className="w-4 h-4 text-emerald-700" /> Live Open-Market Currency Converter
              </h3>
              <button
                type="button"
                onClick={() =>
                  setConvDirection((d) => (d === 'TO_PKR' ? 'FROM_PKR' : 'TO_PKR'))
                }
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                {convDirection === 'TO_PKR' ? 'Switch to PKR -> Foreign' : 'Switch to Foreign -> PKR'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
                  Amount ({convDirection === 'TO_PKR' ? convCurrency : 'PKR'})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={convAmount}
                  onChange={(e) => setConvAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
                  Currency
                </label>
                <select
                  value={convCurrency}
                  onChange={(e) => setConvCurrency(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {(marketOverview?.forexRates ?? []).map((fx) => (
                    <option key={fx.code} value={fx.code}>
                      {fx.code} — {fx.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[11px] font-semibold uppercase text-emerald-800">
                  Converted Value
                </p>
                <p className="text-xl font-extrabold font-mono-num text-emerald-950 mt-0.5">
                  {convertedOutput.primary}
                </p>
                <p className="text-[11px] text-emerald-800 mt-0.5">{convertedOutput.sub}</p>
              </div>
            </div>
          </div>

          {/* 6 Featured Currencies + Expandable 12 More */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Landmark className="w-4 h-4 text-emerald-700" /> Open-Market PKR Exchange Rates
              </h3>
              {extraCurrencies.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllCurrencies((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-900"
                >
                  {showAllCurrencies
                    ? 'Show 6 Featured Only'
                    : `Show ${extraCurrencies.length} More Currencies`}
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">Code</th>
                    <th className="py-2.5 px-4">Currency</th>
                    <th className="py-2.5 px-4 text-right">Buying (PKR)</th>
                    <th className="py-2.5 px-4 text-right">Selling (PKR)</th>
                    <th className="py-2.5 px-4 text-right">24H %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(showAllCurrencies
                    ? [...featuredCurrencies, ...extraCurrencies]
                    : featuredCurrencies
                  ).map((fx) => (
                    <tr key={fx.code} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-bold text-slate-900 font-mono-num">
                        {fx.code}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{fx.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-800">
                        {fx.buyPkr.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-bold text-slate-900">
                        {fx.sellPkr.toFixed(2)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-semibold ${
                          fx.changePct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {fx.changePct >= 0 ? '+' : ''}
                        {fx.changePct.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
