import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';
import * as cheerio from 'cheerio';
import {
  DEFAULT_PSX_INDICES,
  KMI30_UNIVERSE,
  MUFAP_REFERENCE_FUNDS,
} from './src/data/kmi30Universe.ts';
import type {
  DividendAnnouncement,
  Kmi30Stock,
  MarketSyncStatus,
  MufapFundNav,
  PsxIndexCode,
  PsxIndexQuote,
  SnapshotExtractionResponse,
} from './src/types/portfolio.ts';

import {
  mapPsxSectorToShariahCategory,
  parseBehtariFundMeta,
  parseDpsPsxCompanyHtml,
  parseDpsPsxScreenerHtml,
  parseIslamicFundsNavHtml,
  parsePqamclPricesHtml,
  type ParsedMufapNavEntry,
  type ParsedPsxScreenerQuote,
} from './src/utils/liveMarketParsers.ts';

const PORT = Number(process.env.PORT) || 3000;

interface CachedMarketData {
  fetchedAt: number;
  stocks: Kmi30Stock[];
  mufapFunds: MufapFundNav[];
  dividendAnnouncements: DividendAnnouncement[];
  status: MarketSyncStatus;
}

let marketCache: CachedMarketData | null = null;
const CACHE_TTL_MS = 60_000;

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,PKR%\s]/gi, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === 'N/A') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MizanPSXTracker/1.0)',
        Accept: 'text/html,application/xhtml+xml,application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function deriveIndexMembership(listedIn: string): Kmi30Stock['indexMembership'] {
  const tokens = listedIn.toUpperCase().split(/[,\s]+/).filter(Boolean);
  if (tokens.includes('KMI30')) return 'KMI_30';
  if (tokens.includes('KMIALLSHR') && tokens.includes('KSE100')) return 'KSE_100_SHARIAH';
  if (tokens.includes('KMIALLSHR')) return 'KMI_ALL_SHARE';
  return 'PSX_ALL_SHARE';
}

function buildSynthesizedLiveStock(q: ParsedPsxScreenerQuote): Kmi30Stock {
  const indexMembership = deriveIndexMembership(q.listedIn);
  const isShariah = indexMembership !== 'PSX_ALL_SHARE';
  const shariahCategory = mapPsxSectorToShariahCategory(q.sectorName, q.sectorCode, isShariah);
  const changeAbs = Number(((q.price * q.changePct) / 100).toFixed(2));
  const peRatio = q.peRatio ?? 0;
  const eps = peRatio > 0 ? Number((q.price / peRatio).toFixed(2)) : 0;
  const dividendYieldPct = q.dividendYieldPct ?? 0;
  const marketCapBln = q.marketCapBln ?? 0;
  const lastDps =
    dividendYieldPct > 0 ? Number(((q.price * dividendYieldPct) / 100).toFixed(2)) : 0;

  const compliantStatus =
    indexMembership === 'KMI_30'
      ? 'KMI-30 Compliant'
      : indexMembership === 'KSE_100_SHARIAH'
        ? 'KSE-100 Shariah'
        : indexMembership === 'KMI_ALL_SHARE'
          ? 'KMI All-Share'
          : 'PSX Listed';

  return {
    symbol: q.symbol,
    name: `${q.symbol} (${q.sectorName})`,
    sector: q.sectorName,
    shariahCategory,
    indexMembership,
    psxIndexWeightPct: Number(Math.min(5, Math.max(0.01, marketCapBln * 0.015)).toFixed(2)),
    price: q.price,
    change: changeAbs,
    changePct: q.changePct,
    oneYearChangePct: q.oneYearChangePct ?? undefined,
    volume: q.volume,
    high52w: Number((q.price * 1.15).toFixed(2)),
    low52w: Number((q.price * 0.85).toFixed(2)),
    lastDps,
    nextExDate: 'N/A',
    isLivePsxDetected: true,
    ratios: {
      peRatio,
      eps,
      pbRatio: 1.0,
      roePct: 0,
      roaPct: 0,
      dividendYieldPct,
      payoutRatioPct: 0,
      debtToEquity: 0,
      currentRatio: 1.0,
      marketCapBln,
    },
    shariahScreening: {
      debtToAssetsPct: isShariah ? 18.0 : 0,
      nonCompliantInvPct: isShariah ? 5.0 : 0,
      nonCompliantIncomePct: isShariah ? 1.5 : 0,
      illiquidAssetsPct: isShariah ? 45.0 : 0,
      charityPurificationPct: isShariah ? 1.5 : 0,
      compliantStatus,
    },
  };
}

async function syncPsxLiveQuotes(): Promise<{
  quotesMap: Map<string, ParsedPsxScreenerQuote>;
  indices: PsxIndexQuote[];
  kmi30Points: number;
  kmi30ChangePct: number;
  kse100Points: number;
  kse100ChangePct: number;
  isLive: boolean;
}> {
  const quotesMap = new Map<string, ParsedPsxScreenerQuote>();
  const indexMap = new Map<PsxIndexCode, PsxIndexQuote>(
    DEFAULT_PSX_INDICES.map((item) => [item.code, { ...item }]),
  );
  let isLive = false;

  const [screenerResult, indicesResult] = await Promise.allSettled([
    fetchWithTimeout('https://dps.psx.com.pk/screener', 8500),
    fetchWithTimeout('https://dps.psx.com.pk/indices', 6000),
  ]);

  if (screenerResult.status === 'fulfilled') {
    const parsedQuotes = parseDpsPsxScreenerHtml(screenerResult.value);
    for (const q of parsedQuotes) {
      quotesMap.set(q.symbol, q);
    }
    if (quotesMap.size > 5) {
      isLive = true;
    }
  }

  if (indicesResult.status === 'fulfilled') {
    const $ = cheerio.load(indicesResult.value);
    $('table tbody tr').each((_, row) => {
      const cells = $(row).find('td');
      if (cells.length >= 6) {
        const idxCodeRaw = $(cells[0]).text().trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        const pts = parseNumber($(cells[3]).attr('data-order') || $(cells[3]).text());
        const pct = parseNumber($(cells[5]).attr('data-order') || $(cells[5]).text());

        const matchedCode: PsxIndexCode | null =
          idxCodeRaw === 'KMI30'
            ? 'KMI30'
            : idxCodeRaw === 'KSE100'
              ? 'KSE100'
              : idxCodeRaw === 'KMIALLSHR'
                ? 'KMIALLSHR'
                : idxCodeRaw === 'ALLSHR'
                  ? 'ALLSHR'
                  : idxCodeRaw === 'PSXDIV20'
                    ? 'PSXDIV20'
                    : null;

        if (matchedCode) {
          const existing = indexMap.get(matchedCode);
          if (existing) {
            if (pts !== null && pts > 1000) {
              existing.points = Number(pts.toFixed(2));
            }
            if (pct !== null && Math.abs(pct) <= 25) {
              existing.changePct = Number(pct.toFixed(2));
            }
            indexMap.set(matchedCode, existing);
          }
        }
      }
    });
  }

  const indices = Array.from(indexMap.values());
  const kmi30 = indexMap.get('KMI30')!;
  const kse100 = indexMap.get('KSE100')!;

  return {
    quotesMap,
    indices,
    kmi30Points: kmi30.points,
    kmi30ChangePct: kmi30.changePct,
    kse100Points: kse100.points,
    kse100ChangePct: kse100.changePct,
    isLive,
  };
}

interface BehtariFundMapping {
  fundCode: string;
  slug: string;
  provider: MufapFundNav['provider'];
  category: string;
}

const BEHTARI_FUND_SLUGS: BehtariFundMapping[] = [
  { fundCode: 'PQIIF', slug: 'pak-qatar-income-plan', provider: 'PQFT', category: 'Shariah Compliant Income' },
  { fundCode: 'PQICF', slug: 'pak-qatar-cash-plan', provider: 'PQFT', category: 'Shariah Compliant Money Market' },
  { fundCode: 'MICF', slug: 'mahaana-islamic-cash-fund', provider: 'MAHAANA', category: 'Shariah Compliant Money Market' },
  { fundCode: 'MIIETF', slug: 'mahaana-islamic-index-exchange-traded-fund', provider: 'MAHAANA', category: 'Shariah Index ETF' },
  { fundCode: 'MAHAANA_VPS_MM', slug: 'mahaana-igi-islamic-retirement-fund-money-market-sub-fund', provider: 'MAHAANA', category: 'VPS Shariah Money Market' },
  { fundCode: 'MAHAANA_VPS_EQ', slug: 'mahaana-igi-islamic-retirement-fund-equity-sub-fund', provider: 'MAHAANA', category: 'VPS Shariah Equity' },
  { fundCode: 'MAHAANA_VPS_DT', slug: 'mahaana-igi-islamic-retirement-fund-debt-sub-fund', provider: 'MAHAANA', category: 'VPS Shariah Debt' },
  { fundCode: 'MIF', slug: 'al-meezan-meezan-islamic-fund', provider: 'OTHER', category: 'Shariah Compliant Equity' },
  { fundCode: 'MCF', slug: 'meezan-cash-fund', provider: 'OTHER', category: 'Shariah Compliant Money Market' },
  { fundCode: 'NBP_ISF', slug: 'nbp-islamic-stock-fund', provider: 'OTHER', category: 'Shariah Compliant Equity' },
  { fundCode: 'MTPF_MM', slug: 'meezan-tahaffuz-pension-fund-money-market-sub-fund', provider: 'OTHER', category: 'VPS Shariah Money Market' },
  { fundCode: 'MTPF_EQ', slug: 'meezan-tahaffuz-pension-fund-equity-sub-fund', provider: 'OTHER', category: 'VPS Shariah Equity' },
  { fundCode: 'MTPF_DT', slug: 'meezan-tahaffuz-pension-fund-debt-sub-fund', provider: 'OTHER', category: 'VPS Shariah Debt' },
  { fundCode: 'NBP_IPF_MM', slug: 'nbp-islamic-pension-fund-money-market-sub-fund', provider: 'OTHER', category: 'VPS Shariah Money Market' },
  { fundCode: 'PKISF', slug: 'pak-qatar-islamic-stock-fund', provider: 'PQFT', category: 'Shariah Compliant Equity' },
  { fundCode: 'PQDDP', slug: 'pak-qatar-daily-dividend-plan', provider: 'PQFT', category: 'Shariah Compliant Money Market' },
  { fundCode: 'PQIPF_MM', slug: 'pak-qatar-islamic-pension-fund-money-market-sub-fund', provider: 'PQFT', category: 'VPS Shariah Money Market' },
  { fundCode: 'PQIPF_EQ', slug: 'pak-qatar-islamic-pension-fund-equity-sub-fund', provider: 'PQFT', category: 'VPS Shariah Equity' },
];

function inferProviderFromName(name: string): MufapFundNav['provider'] {
  const lower = name.toLowerCase();
  if (lower.includes('pak-qatar') || lower.includes('pak qatar') || lower.includes('pqft')) {
    return 'PQFT';
  }
  if (lower.includes('mahaana')) return 'MAHAANA';
  return 'OTHER';
}

function matchEntryToFundCode(entry: ParsedMufapNavEntry): string | null {
  const lower = entry.fundName.toLowerCase();
  if (lower.includes('pak-qatar') || lower.includes('pak qatar')) {
    if (lower.includes('pension') && lower.includes('money market')) return 'PQIPF_MM';
    if (lower.includes('pension') && lower.includes('equity')) return 'PQIPF_EQ';
    if (lower.includes('daily dividend')) return 'PQDDP';
    if (lower.includes('stock')) return 'PKISF';
    if (lower.includes('income')) return 'PQIIF';
    if (lower.includes('cash')) return 'PQICF';
  }
  if (lower.includes('mahaana')) {
    if (lower.includes('etf') || lower.includes('index')) return 'MIIETF';
    if (lower.includes('cash') || lower.includes('save')) return 'MICF';
    if (lower.includes('money market')) return 'MAHAANA_VPS_MM';
    if (lower.includes('equity')) return 'MAHAANA_VPS_EQ';
    if (lower.includes('debt')) return 'MAHAANA_VPS_DT';
  }
  if (lower.includes('meezan')) {
    if (lower.includes('islamic fund')) return 'MIF';
    if (lower.includes('cash fund')) return 'MCF';
    if (lower.includes('tahaffuz') && lower.includes('money market')) return 'MTPF_MM';
    if (lower.includes('tahaffuz') && lower.includes('equity')) return 'MTPF_EQ';
    if (lower.includes('tahaffuz') && lower.includes('debt')) return 'MTPF_DT';
  }
  if (lower.includes('nbp') && lower.includes('islamic')) {
    if (lower.includes('stock fund')) return 'NBP_ISF';
    if (lower.includes('pension') && lower.includes('money market')) return 'NBP_IPF_MM';
  }
  return null;
}

function makeShortFundCode(name: string, idx: number): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const acronym = words
    .slice(0, 5)
    .map((w) => w[0].toUpperCase())
    .join('');
  return `${acronym || 'MF'}_${idx}`;
}

async function syncMufapLiveNavs(): Promise<{
  navMap: Map<string, { nav: number; ytdReturnPct: number; oneYearReturnPct: number | null; validityDate: string }>;
  extraLiveFunds: MufapFundNav[];
  isLive: boolean;
}> {
  const navMap = new Map<
    string,
    { nav: number; ytdReturnPct: number; oneYearReturnPct: number | null; validityDate: string }
  >();
  let isLive = false;

  const upsertNavCandidate = (
    fundCode: string,
    nav: number,
    validityDate: string,
    oneYearReturnPct: number | null,
    ytdReturnPct?: number,
  ) => {
    if (!Number.isFinite(nav) || nav <= 0) return;
    isLive = true;
    const prev = navMap.get(fundCode);
    const shouldReplace =
      !prev ||
      validityDate > prev.validityDate ||
      (validityDate === prev.validityDate && oneYearReturnPct !== null && prev.oneYearReturnPct === null);

    if (shouldReplace) {
      navMap.set(fundCode, {
        nav: Number(nav.toFixed(4)),
        ytdReturnPct:
          ytdReturnPct ?? oneYearReturnPct ?? prev?.ytdReturnPct ?? 0,
        oneYearReturnPct: oneYearReturnPct ?? prev?.oneYearReturnPct ?? null,
        validityDate: validityDate || prev?.validityDate || new Date().toISOString().slice(0, 10),
      });
    } else if (prev && prev.oneYearReturnPct === null && oneYearReturnPct !== null) {
      navMap.set(fundCode, {
        ...prev,
        oneYearReturnPct,
        ytdReturnPct: prev.ytdReturnPct !== 0 ? prev.ytdReturnPct : oneYearReturnPct,
      });
    }
  };

  // Parallel live fetches: Behtari MUFAP mirrors (with exact date & 1Y return), PQAMCL official prices, IslamicFunds.pk MUFAP table
  const behtariPromise = Promise.allSettled(
    BEHTARI_FUND_SLUGS.map(async (item) => {
      const html = await fetchWithTimeout(`https://behtari.com/mutual-funds/${item.slug}`, 6000);
      const parsed = parseBehtariFundMeta(html);
      return { item, parsed };
    }),
  );

  const pqamclPromise = fetchWithTimeout('https://www.pqamcl.com/new-funds-prices/', 6500).catch(
    () => null,
  );
  const islamicFundsPromise = fetchWithTimeout('https://islamicfunds.pk/nav', 6500).catch(
    () => null,
  );

  const [behtariResults, pqamclHtml, islamicFundsHtml] = await Promise.all([
    behtariPromise,
    pqamclPromise,
    islamicFundsPromise,
  ]);

  const extraFundMap = new Map<string, MufapFundNav>();
  const referenceCodes = new Set(MUFAP_REFERENCE_FUNDS.map((f) => f.fundCode));

  for (const res of behtariResults) {
    if (res.status !== 'fulfilled' || !res.value.parsed) continue;
    const { item, parsed } = res.value;
    upsertNavCandidate(
      item.fundCode,
      parsed.nav,
      parsed.validityDate,
      parsed.oneYearReturnPct,
      parsed.oneYearReturnPct ?? 0,
    );
    if (!referenceCodes.has(item.fundCode)) {
      extraFundMap.set(item.fundCode, {
        fundCode: item.fundCode,
        fundName: parsed.fundName,
        provider: item.provider,
        category: item.category,
        nav: parsed.nav,
        ytdReturnPct: parsed.oneYearReturnPct ?? 0,
        oneYearReturnPct: parsed.oneYearReturnPct ?? undefined,
        validityDate: parsed.validityDate,
        source: 'LIVE_MUFAP',
      });
    }
  }

  if (pqamclHtml) {
    const pqEntries = parsePqamclPricesHtml(pqamclHtml);
    for (const entry of pqEntries) {
      const matched = matchEntryToFundCode(entry);
      if (matched) {
        upsertNavCandidate(matched, entry.nav, entry.validityDate, entry.oneYearReturnPct);
      }
    }
  }

  let extraCounter = 1;
  if (islamicFundsHtml) {
    const ifEntries = parseIslamicFundsNavHtml(islamicFundsHtml);
    for (const entry of ifEntries) {
      const matched = matchEntryToFundCode(entry);
      if (matched) {
        upsertNavCandidate(matched, entry.nav, entry.validityDate, entry.oneYearReturnPct);
        const existingExtra = extraFundMap.get(matched);
        if (existingExtra && entry.validityDate >= existingExtra.validityDate) {
          extraFundMap.set(matched, {
            ...existingExtra,
            nav: entry.nav,
            validityDate: entry.validityDate,
          });
        }
        continue;
      }

      const nameKey = entry.fundName.toLowerCase();
      const alreadyTracked = Array.from(extraFundMap.values()).some(
        (f) => f.fundName.toLowerCase() === nameKey,
      );
      if (!alreadyTracked) {
        const code = makeShortFundCode(entry.fundName, extraCounter++);
        extraFundMap.set(code, {
          fundCode: code,
          fundName: entry.fundName,
          provider: inferProviderFromName(entry.fundName),
          category: entry.category || 'Shariah Compliant Fund',
          nav: entry.nav,
          ytdReturnPct: 0,
          validityDate: entry.validityDate,
          source: 'LIVE_MUFAP',
        });
        isLive = true;
      }
    }
  }

  const extraLiveFunds = Array.from(extraFundMap.values()).sort((a, b) =>
    a.fundName.localeCompare(b.fundName),
  );

  return { navMap, extraLiveFunds, isLive };
}

async function syncPsxDividendAnnouncements(
  stocks: Kmi30Stock[],
): Promise<DividendAnnouncement[]> {
  const announcements: DividendAnnouncement[] = [];
  const seen = new Set<string>();

  try {
    const html = await fetchWithTimeout('https://dps.psx.com.pk/payouts', 5000);
    const $ = cheerio.load(html);
    $('table tbody tr').each((_, row) => {
      const cells = $(row).find('td');
      if (cells.length >= 4) {
        const symbol = $(cells[0]).text().trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
        const payoutText = $(cells[1]).text().trim() + ' ' + $(cells[2]).text().trim();
        const dateText = $(cells[3]).text().trim();
        const cashMatch = payoutText.match(/(\d+(?:\.\d+)?)\s*%\s*\(?D|Cash\s*Dividend\s*(\d+(?:\.\d+)?)%/i);
        const pctVal = cashMatch ? Number(cashMatch[1] || cashMatch[2]) : null;
        if (symbol && pctVal !== null && pctVal > 0) {
          const dps = Number(((pctVal / 100) * 10).toFixed(2));
          const parsedDate = /\d{4}-\d{2}-\d{2}/.test(dateText)
            ? dateText.match(/\d{4}-\d{2}-\d{2}/)![0]
            : new Date().toISOString().slice(0, 10);
          const key = `${symbol}:${parsedDate}`;
          if (!seen.has(key)) {
            seen.add(key);
            announcements.push({
              symbol,
              dps,
              exDate: parsedDate,
              payoutDate: addDaysIso(parsedDate, 14),
              title: `${symbol} PSX Cash Dividend (${pctVal}%)`,
              source: 'LIVE_DPS_PSX',
            });
          }
        }
      }
    });
  } catch {
    // Fallback to upcoming dividend calendar below
  }

  for (const s of stocks) {
    if (s.lastDps > 0 && s.nextExDate && s.nextExDate !== 'N/A') {
      const key = `${s.symbol}:${s.nextExDate}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const interimDps = Number(Math.max(1, s.lastDps / 4).toFixed(2));
      announcements.push({
        symbol: s.symbol,
        dps: interimDps,
        exDate: s.nextExDate,
        payoutDate: addDaysIso(s.nextExDate, 14),
        title: `${s.symbol} Quarterly Shariah Cash Dividend`,
        source: 'PSX_SCHEDULE',
      });
    }
  }

  return announcements;
}

async function getMergedMarketSnapshot(forceRefresh = false): Promise<CachedMarketData> {
  if (!forceRefresh && marketCache && Date.now() - marketCache.fetchedAt < CACHE_TTL_MS) {
    return marketCache;
  }

  const [psxRes, mufapRes] = await Promise.all([syncPsxLiveQuotes(), syncMufapLiveNavs()]);

  const seenSymbols = new Set<string>();
  const mergedWithLiveCaps: Kmi30Stock[] = KMI30_UNIVERSE.map((stock) => {
    seenSymbols.add(stock.symbol);
    const live = psxRes.quotesMap.get(stock.symbol);
    if (!live) return stock;
    const changeAbs = Number(((live.price * live.changePct) / 100).toFixed(2));
    const updatedPe =
      live.peRatio ??
      (stock.ratios.eps > 0 ? Number((live.price / stock.ratios.eps).toFixed(2)) : stock.ratios.peRatio);
    const updatedYield =
      live.dividendYieldPct ??
      (live.price > 0 ? Number(((stock.lastDps / live.price) * 100).toFixed(2)) : stock.ratios.dividendYieldPct);
    const updatedEps =
      updatedPe > 0 ? Number((live.price / updatedPe).toFixed(2)) : stock.ratios.eps;
    const indexMembership = live.listedIn ? deriveIndexMembership(live.listedIn) : stock.indexMembership;
    return {
      ...stock,
      indexMembership,
      price: live.price,
      change: changeAbs,
      changePct: live.changePct,
      oneYearChangePct: live.oneYearChangePct ?? stock.oneYearChangePct,
      volume: live.volume > 0 ? live.volume : stock.volume,
      ratios: {
        ...stock.ratios,
        peRatio: updatedPe,
        eps: updatedEps,
        dividendYieldPct: updatedYield,
        marketCapBln: live.marketCapBln ?? stock.ratios.marketCapBln,
      },
    };
  });

  // Compute KMI-30 / Core Shariah index weights from core universe caps
  const coreUniverseCap = mergedWithLiveCaps.reduce(
    (sum, s) => sum + Math.max(0, s.ratios.marketCapBln),
    0,
  );
  const reweightedCore: Kmi30Stock[] =
    psxRes.isLive && coreUniverseCap > 0
      ? mergedWithLiveCaps.map((s) => ({
          ...s,
          psxIndexWeightPct: Number(((s.ratios.marketCapBln / coreUniverseCap) * 100).toFixed(2)),
        }))
      : mergedWithLiveCaps;

  // Include ALL remaining live listed PSX symbols detected from dps.psx.com.pk/screener
  const additionalLiveStocks: Kmi30Stock[] = [];
  for (const [symbol, q] of psxRes.quotesMap.entries()) {
    if (seenSymbols.has(symbol)) continue;
    seenSymbols.add(symbol);
    additionalLiveStocks.push(buildSynthesizedLiveStock(q));
  }
  additionalLiveStocks.sort((a, b) => b.ratios.marketCapBln - a.ratios.marketCapBln);

  const mergedStocks: Kmi30Stock[] = [...reweightedCore, ...additionalLiveStocks];

  const mufapMergedCore: MufapFundNav[] = MUFAP_REFERENCE_FUNDS.map((f) => {
    const live = mufapRes.navMap.get(f.fundCode);
    const psxEtfQuote = f.fundCode === 'MIIETF' ? psxRes.quotesMap.get('MIIETF') : undefined;
    if (!live && !psxEtfQuote) return f;

    const chosenNav = live?.nav ?? psxEtfQuote?.price ?? f.nav;
    const chosenOneYear =
      live?.oneYearReturnPct ?? psxEtfQuote?.oneYearChangePct ?? f.oneYearReturnPct;
    const chosenYtd =
      live && live.ytdReturnPct !== 0
        ? live.ytdReturnPct
        : chosenOneYear !== undefined
          ? chosenOneYear
          : f.ytdReturnPct;

    return {
      ...f,
      nav: chosenNav,
      ytdReturnPct: chosenYtd,
      oneYearReturnPct: chosenOneYear,
      validityDate: live?.validityDate || f.validityDate,
      source: 'LIVE_MUFAP',
    };
  });

  const mergedFunds: MufapFundNav[] = [...mufapMergedCore, ...mufapRes.extraLiveFunds];
  const dividendAnnouncements = await syncPsxDividendAnnouncements(reweightedCore);

  const snapshot: CachedMarketData = {
    fetchedAt: Date.now(),
    stocks: mergedStocks,
    mufapFunds: mergedFunds,
    dividendAnnouncements,
    status: {
      psxSource: psxRes.isLive ? 'LIVE_DPS_PSX' : 'REFERENCE_SNAPSHOT',
      mufapSource: mufapRes.isLive ? 'LIVE_MUFAP' : 'REFERENCE_SNAPSHOT',
      lastSyncedAt: new Date().toISOString(),
      kmi30IndexPoints: psxRes.kmi30Points,
      kmi30ChangePct: psxRes.kmi30ChangePct,
      kse100IndexPoints: psxRes.kse100Points,
      kse100ChangePct: psxRes.kse100ChangePct,
      indices: psxRes.indices,
      psxSymbolCount: mergedStocks.length,
      mufapFundCount: mergedFunds.length,
    },
  };

  marketCache = snapshot;
  return snapshot;
}

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_HINTS = new Set(['AUTO', 'INVESTIFY_PSX', 'PQFT_MUTUAL_FUND', 'MAHAANA_RETIREMENT']);
const VALID_PSX_SYMBOL_REGEX = /^[A-Z0-9-]{1,12}$/;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/market/sync', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await getMergedMarketSnapshot(force);
      res.json({
        stocks: data.stocks,
        mufapFunds: data.mufapFunds,
        dividendAnnouncements: data.dividendAnnouncements,
        status: data.status,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Market sync failed';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/market/quote/:symbol', async (req, res) => {
    try {
      const cleanSymbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!VALID_PSX_SYMBOL_REGEX.test(cleanSymbol)) {
        res.status(400).json({ error: 'Invalid PSX stock symbol format.' });
        return;
      }

      const cached = await getMergedMarketSnapshot(false);
      const existing = cached.stocks.find((s) => s.symbol === cleanSymbol);

      try {
        const companyUrl = `https://dps.psx.com.pk/company/${encodeURIComponent(cleanSymbol)}`;
        const companyHtml = await fetchWithTimeout(companyUrl, 5500);
        const parsed = parseDpsPsxCompanyHtml(cleanSymbol, companyHtml);
        if (parsed) {
          const isShariah = existing ? existing.indexMembership !== 'PSX_ALL_SHARE' : false;
          const shariahCategory =
            existing?.shariahCategory ?? mapPsxSectorToShariahCategory(parsed.sectorName, '', isShariah);
          const mergedStock: Kmi30Stock = existing
            ? {
                ...existing,
                name: parsed.name || existing.name,
                sector: parsed.sectorName || existing.sector,
                price: parsed.price,
                change: parsed.change,
                changePct: parsed.changePct,
                high52w: parsed.high52w ?? existing.high52w,
                low52w: parsed.low52w ?? existing.low52w,
                volume: parsed.volume > 0 ? parsed.volume : existing.volume,
              }
            : {
                symbol: cleanSymbol,
                name: parsed.name,
                sector: parsed.sectorName,
                shariahCategory,
                indexMembership: 'PSX_ALL_SHARE',
                psxIndexWeightPct: 0.05,
                price: parsed.price,
                change: parsed.change,
                changePct: parsed.changePct,
                volume: parsed.volume,
                high52w: parsed.high52w ?? Number((parsed.price * 1.15).toFixed(2)),
                low52w: parsed.low52w ?? Number((parsed.price * 0.85).toFixed(2)),
                lastDps: 0,
                nextExDate: 'N/A',
                isLivePsxDetected: true,
                ratios: {
                  peRatio: 0,
                  eps: 0,
                  pbRatio: 1,
                  roePct: 0,
                  roaPct: 0,
                  dividendYieldPct: 0,
                  payoutRatioPct: 0,
                  debtToEquity: 0,
                  currentRatio: 1,
                  marketCapBln: 0,
                },
                shariahScreening: {
                  debtToAssetsPct: 0,
                  nonCompliantInvPct: 0,
                  nonCompliantIncomePct: 0,
                  illiquidAssetsPct: 0,
                  charityPurificationPct: 0,
                  compliantStatus: 'PSX Listed',
                },
              };

          if (marketCache) {
            const idx = marketCache.stocks.findIndex((s) => s.symbol === cleanSymbol);
            if (idx >= 0) {
              marketCache.stocks[idx] = mergedStock;
            } else {
              marketCache.stocks.push(mergedStock);
            }
          }

          res.json({ stock: mergedStock, source: 'LIVE_DPS_PSX_COMPANY' });
          return;
        }
      } catch {
        // Fallback to cached screener entry if available
      }

      if (existing) {
        res.json({ stock: existing, source: 'CACHED_DPS_PSX' });
        return;
      }

      res.status(404).json({ error: `Symbol ${cleanSymbol} not found on PSX.` });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to lookup symbol.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/extract-snapshot', async (req, res) => {
    try {
      const { imageBase64, mimeType, snapshotTypeHint } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || imageBase64.length < 32 || imageBase64.length > 10_000_000) {
        res.status(400).json({ error: 'Invalid or oversized snapshot image payload.' });
        return;
      }
      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported image format. Please upload PNG, JPEG, or WEBP.' });
        return;
      }
      const hint =
        typeof snapshotTypeHint === 'string' && ALLOWED_HINTS.has(snapshotTypeHint)
          ? snapshotTypeHint
          : 'AUTO';

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error:
            'Gemini API key is not configured in Settings > Secrets. Please add GEMINI_API_KEY or use CSV/manual import.',
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = `You are a Pakistan financial portfolio snapshot parser.
Extract structured holdings from the uploaded screenshot.
Hint from user: ${hint}.
Supported sources:
1) Investify.pk / PSX stock holdings screenshot: extract stock ticker symbols (uppercase PSX tickers like MEBL, OGDC, MARI, EFERT, FFC, LUCK, SYS, HUBC, etc.), company name if visible, shares/quantity, average buy price (avgCost), and current price if shown.
2) PQFT (Pak-Qatar Family Takaful / Pak-Qatar Islamic Income or Cash Low-Risk Shariah Mutual Fund): extract fund name, provider='PQFT', accountType='MUTUAL_FUND', riskProfile='LOW_RISK_SHARIAH', units, NAV, invested amount, and current value.
3) Mahaana Retirement Plan (VPS) or Mahaana Save+/MIIETF: extract fund/sub-fund name, provider='MAHAANA', accountType='RETIREMENT_VPS' (or 'MUTUAL_FUND' if Save+/ETF), riskProfile ('LOW_RISK_SHARIAH' for Money Market/Debt, 'EQUITY_SHARIAH' for Equity, 'BALANCED_SHARIAH' for Balanced), units, NAV, invested amount, and current value.

Rules:
- Remove commas and PKR/Rs prefixes from numbers.
- If units or NAV is not explicitly shown for a fund, estimate units = currentValue / 100 and nav = 100 only if both are absent, otherwise compute missing value cleanly from units * nav.
- Return empty arrays for sections not present in the image.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              snapshotType: {
                type: Type.STRING,
                description: 'One of INVESTIFY_PSX, PQFT_MUTUAL_FUND, MAHAANA_RETIREMENT, or MIXED',
              },
              summaryNote: {
                type: Type.STRING,
                description: 'Short 1-sentence summary of what was extracted from the image.',
              },
              holdings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    symbol: { type: Type.STRING },
                    name: { type: Type.STRING },
                    shares: { type: Type.NUMBER },
                    avgCost: { type: Type.NUMBER },
                    currentPrice: { type: Type.NUMBER },
                  },
                  required: ['symbol', 'shares', 'avgCost'],
                },
              },
              funds: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    provider: { type: Type.STRING },
                    fundName: { type: Type.STRING },
                    accountType: { type: Type.STRING },
                    riskProfile: { type: Type.STRING },
                    units: { type: Type.NUMBER },
                    nav: { type: Type.NUMBER },
                    investedAmount: { type: Type.NUMBER },
                    currentValue: { type: Type.NUMBER },
                  },
                  required: [
                    'provider',
                    'fundName',
                    'accountType',
                    'riskProfile',
                    'units',
                    'nav',
                    'investedAmount',
                    'currentValue',
                  ],
                },
              },
            },
            required: ['snapshotType', 'summaryNote', 'holdings', 'funds'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as SnapshotExtractionResponse;
      res.json(parsed);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to extract portfolio snapshot.';
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
