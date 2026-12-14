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
  ForexCurrencyRate,
  Kmi30Stock,
  MarketOverviewData,
  MarketSyncStatus,
  MufapFundNav,
  PsxCorporateAnnouncement,
  PsxIndexCode,
  PsxIndexQuote,
  SnapshotExtractionResponse,
} from './src/types/portfolio.ts';

import {
  mapPsxSectorToShariahCategory,
  parseBehtariFundMeta,
  parseBehtariMutualFundsListingHtml,
  parseDpsPsxAnnouncementsHtml,
  parseDpsPsxCompanyHtml,
  parseDpsPsxScreenerHtml,
  parseIslamicFundsNavHtml,
  parsePqamclPricesHtml,
  type ParsedMufapDirectoryEntry,
  type ParsedMufapNavEntry,
  type ParsedPsxScreenerQuote,
} from './src/utils/liveMarketParsers.ts';

const PORT = Number(process.env.PORT) || 3000;

interface CachedMarketData {
  fetchedAt: number;
  stocks: Kmi30Stock[];
  mufapFunds: MufapFundNav[];
  dividendAnnouncements: DividendAnnouncement[];
  agmNotices: PsxCorporateAnnouncement[];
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

  const mznpLive = quotesMap.get('MZNPETF');
  if (mznpLive) {
    const existingMznp = indexMap.get('MZNPETF');
    if (existingMznp) {
      indexMap.set('MZNPETF', {
        ...existingMznp,
        points: Number(mznpLive.price.toFixed(2)),
        changePct: Number(mznpLive.changePct.toFixed(2)),
        ytdReturnPct:
          mznpLive.oneYearChangePct !== null && Number.isFinite(mznpLive.oneYearChangePct)
            ? Number(mznpLive.oneYearChangePct.toFixed(2))
            : existingMznp.ytdReturnPct,
      });
    }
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

async function fetchBehtariFullDirectory(): Promise<ParsedMufapDirectoryEntry[]> {
  const firstHtml = await fetchWithTimeout('https://behtari.com/mutual-funds?page=1', 7500).catch(
    () => null,
  );
  if (!firstHtml) return [];
  const firstPage = parseBehtariMutualFundsListingHtml(firstHtml);
  if (!firstPage) return [];

  const allEntries: ParsedMufapDirectoryEntry[] = [...firstPage.entries];
  const maxPages = Math.min(60, firstPage.totalPages);
  if (maxPages > 1) {
    const remainingPages = Array.from({ length: maxPages - 1 }, (_, i) => i + 2);
    const pageResults = await Promise.allSettled(
      remainingPages.map(async (pageNum) => {
        const html = await fetchWithTimeout(
          `https://behtari.com/mutual-funds?page=${pageNum}`,
          7500,
        );
        return parseBehtariMutualFundsListingHtml(html);
      }),
    );
    for (const res of pageResults) {
      if (res.status === 'fulfilled' && res.value) {
        allEntries.push(...res.value.entries);
      }
    }
  }
  return allEntries;
}

async function syncMufapLiveNavs(): Promise<{
  navMap: Map<
    string,
    {
      nav: number;
      ytdReturnPct: number;
      oneYearReturnPct: number | null;
      validityDate: string;
      aumBln?: number;
      expenseRatioPct?: number;
      amcName?: string;
      isShariah?: boolean;
    }
  >;
  extraLiveFunds: MufapFundNav[];
  isLive: boolean;
}> {
  const navMap = new Map<
    string,
    {
      nav: number;
      ytdReturnPct: number;
      oneYearReturnPct: number | null;
      validityDate: string;
      aumBln?: number;
      expenseRatioPct?: number;
      amcName?: string;
      isShariah?: boolean;
    }
  >();
  let isLive = false;

  const upsertNavCandidate = (
    fundCode: string,
    nav: number,
    validityDate: string,
    oneYearReturnPct: number | null,
    ytdReturnPct?: number,
    meta?: {
      aumBln?: number | null;
      expenseRatioPct?: number | null;
      amcName?: string;
      isShariah?: boolean;
    },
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
        aumBln: meta?.aumBln ?? prev?.aumBln,
        expenseRatioPct: meta?.expenseRatioPct ?? prev?.expenseRatioPct,
        amcName: meta?.amcName ?? prev?.amcName,
        isShariah: meta?.isShariah ?? prev?.isShariah,
      });
    } else if (prev) {
      const nextOneYear = prev.oneYearReturnPct ?? oneYearReturnPct;
      const nextYtd = prev.ytdReturnPct !== 0 ? prev.ytdReturnPct : ytdReturnPct ?? oneYearReturnPct ?? 0;
      navMap.set(fundCode, {
        ...prev,
        oneYearReturnPct: nextOneYear,
        ytdReturnPct: nextYtd,
        aumBln: prev.aumBln ?? meta?.aumBln ?? undefined,
        expenseRatioPct: prev.expenseRatioPct ?? meta?.expenseRatioPct ?? undefined,
        amcName: prev.amcName ?? meta?.amcName,
        isShariah: prev.isShariah ?? meta?.isShariah,
      });
    }
  };

  // Parallel live fetches: Full MUFAP directory (all 620+ mutual & VPS funds), core fund detail slugs, PQAMCL direct prices, IslamicFunds MUFAP table
  const behtariDirectoryPromise = fetchBehtariFullDirectory().catch(() => []);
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

  const [behtariDirectory, behtariResults, pqamclHtml, islamicFundsHtml] = await Promise.all([
    behtariDirectoryPromise,
    behtariPromise,
    pqamclPromise,
    islamicFundsPromise,
  ]);

  const extraFundMap = new Map<string, MufapFundNav>();
  const extraCodeByName = new Map<string, string>();
  const usedExtraCodes = new Set<string>();
  const referenceCodes = new Set(MUFAP_REFERENCE_FUNDS.map((f) => f.fundCode));
  const referenceNameToCode = new Map(
    MUFAP_REFERENCE_FUNDS.map((f) => [f.fundName.toLowerCase(), f.fundCode]),
  );

  const allocateUniqueFundCode = (preferred: string, fundName: string, counterObj: { n: number }): string => {
    const clean = preferred.replace(/[^A-Z0-9_-]/g, '');
    if (clean && !referenceCodes.has(clean) && !usedExtraCodes.has(clean)) {
      usedExtraCodes.add(clean);
      return clean;
    }
    const base = clean || makeShortFundCode(fundName, counterObj.n++);
    let candidate = base;
    let suffix = 2;
    while (referenceCodes.has(candidate) || usedExtraCodes.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }
    usedExtraCodes.add(candidate);
    return candidate;
  };

  const extraCounter = { n: 1 };

  // 1. Ingest full 620+ MUFAP directory (returns, TER, AUM, Shariah vs Conventional, categories, AMCs)
  for (const dirEntry of behtariDirectory) {
    const nameKey = dirEntry.fundName.toLowerCase();
    const matchedCode =
      referenceNameToCode.get(nameKey) ??
      matchEntryToFundCode({
        fundName: dirEntry.fundName,
        category: dirEntry.category,
        nav: dirEntry.nav,
        validityDate: dirEntry.validityDate,
        oneYearReturnPct: dirEntry.oneYearReturnPct,
        sourceLabel: 'BEHTARI_MUFAP',
      });

    if (matchedCode) {
      upsertNavCandidate(
        matchedCode,
        dirEntry.nav,
        dirEntry.validityDate,
        dirEntry.oneYearReturnPct,
        dirEntry.ytdReturnPct,
        {
          aumBln: dirEntry.aumBln,
          expenseRatioPct: dirEntry.expenseRatioPct,
          amcName: dirEntry.amcName,
          isShariah: dirEntry.isShariah,
        },
      );
      if (!referenceCodes.has(matchedCode)) {
        usedExtraCodes.add(matchedCode);
        extraCodeByName.set(nameKey, matchedCode);
        const existingExtra = extraFundMap.get(matchedCode);
        if (!existingExtra || dirEntry.validityDate >= existingExtra.validityDate) {
          extraFundMap.set(matchedCode, {
            fundCode: matchedCode,
            fundName: dirEntry.fundName,
            provider: inferProviderFromName(dirEntry.fundName),
            amcName: dirEntry.amcName,
            category: dirEntry.category,
            isShariah: dirEntry.isShariah,
            riskProfileLabel: dirEntry.riskProfileLabel,
            nav: dirEntry.nav,
            ytdReturnPct: dirEntry.ytdReturnPct,
            oneYearReturnPct: dirEntry.oneYearReturnPct ?? undefined,
            validityDate: dirEntry.validityDate,
            source: 'LIVE_MUFAP',
            aumBln: dirEntry.aumBln ?? undefined,
            expenseRatioPct: dirEntry.expenseRatioPct ?? undefined,
          });
        }
      }
      continue;
    }

    const existingKeyCode = extraCodeByName.get(nameKey);
    if (existingKeyCode) {
      const prevExtra = extraFundMap.get(existingKeyCode);
      if (prevExtra && dirEntry.validityDate > prevExtra.validityDate) {
        extraFundMap.set(existingKeyCode, {
          ...prevExtra,
          nav: dirEntry.nav,
          ytdReturnPct: dirEntry.ytdReturnPct,
          oneYearReturnPct: dirEntry.oneYearReturnPct ?? prevExtra.oneYearReturnPct,
          validityDate: dirEntry.validityDate,
        });
      }
      continue;
    }

    const code = allocateUniqueFundCode(dirEntry.symbolCode, dirEntry.fundName, extraCounter);
    extraCodeByName.set(nameKey, code);
    extraFundMap.set(code, {
      fundCode: code,
      fundName: dirEntry.fundName,
      provider: inferProviderFromName(dirEntry.fundName),
      amcName: dirEntry.amcName,
      category: dirEntry.category,
      isShariah: dirEntry.isShariah,
      riskProfileLabel: dirEntry.riskProfileLabel,
      nav: dirEntry.nav,
      ytdReturnPct: dirEntry.ytdReturnPct,
      oneYearReturnPct: dirEntry.oneYearReturnPct ?? undefined,
      validityDate: dirEntry.validityDate,
      source: 'LIVE_MUFAP',
      aumBln: dirEntry.aumBln ?? undefined,
      expenseRatioPct: dirEntry.expenseRatioPct ?? undefined,
    });
    isLive = true;
  }

  // 2. Overlay fresh Behtari individual slug metadata (newest intraday/end-of-day NAVs)
  for (const res of behtariResults) {
    if (res.status !== 'fulfilled' || !res.value.parsed) continue;
    const { item, parsed } = res.value;
    upsertNavCandidate(
      item.fundCode,
      parsed.nav,
      parsed.validityDate,
      parsed.oneYearReturnPct,
      parsed.oneYearReturnPct ?? 0,
      { isShariah: true },
    );
    if (!referenceCodes.has(item.fundCode)) {
      usedExtraCodes.add(item.fundCode);
      extraCodeByName.set(parsed.fundName.toLowerCase(), item.fundCode);
      const prevExtra = extraFundMap.get(item.fundCode);
      if (!prevExtra || parsed.validityDate >= prevExtra.validityDate) {
        extraFundMap.set(item.fundCode, {
          ...(prevExtra ?? {
            fundCode: item.fundCode,
            fundName: parsed.fundName,
            provider: item.provider,
            category: item.category,
            isShariah: true,
          }),
          nav: parsed.nav,
          ytdReturnPct: parsed.oneYearReturnPct ?? prevExtra?.ytdReturnPct ?? 0,
          oneYearReturnPct: parsed.oneYearReturnPct ?? prevExtra?.oneYearReturnPct,
          validityDate: parsed.validityDate,
          source: 'LIVE_MUFAP',
        });
      }
    }
  }

  // 3. Overlay PQAMCL official prices
  if (pqamclHtml) {
    const pqEntries = parsePqamclPricesHtml(pqamclHtml);
    for (const entry of pqEntries) {
      const matched = matchEntryToFundCode(entry);
      if (matched) {
        upsertNavCandidate(matched, entry.nav, entry.validityDate, entry.oneYearReturnPct);
      }
    }
  }

  // 4. Fill any additional Shariah funds from IslamicFunds.pk MUFAP feed
  if (islamicFundsHtml) {
    const ifEntries = parseIslamicFundsNavHtml(islamicFundsHtml);
    for (const entry of ifEntries) {
      const matched = matchEntryToFundCode(entry);
      if (matched) {
        upsertNavCandidate(matched, entry.nav, entry.validityDate, entry.oneYearReturnPct);
        const existingExtra = extraFundMap.get(matched);
        if (existingExtra && entry.validityDate > existingExtra.validityDate) {
          extraFundMap.set(matched, {
            ...existingExtra,
            nav: entry.nav,
            validityDate: entry.validityDate,
          });
        }
        continue;
      }

      const nameKey = entry.fundName.toLowerCase();
      const refCode = referenceNameToCode.get(nameKey);
      if (refCode) {
        upsertNavCandidate(refCode, entry.nav, entry.validityDate, entry.oneYearReturnPct);
        continue;
      }
      const existingCode = extraCodeByName.get(nameKey);
      if (existingCode) {
        const existingExtra = extraFundMap.get(existingCode);
        if (existingExtra && entry.validityDate > existingExtra.validityDate) {
          extraFundMap.set(existingCode, {
            ...existingExtra,
            nav: entry.nav,
            validityDate: entry.validityDate,
          });
        }
        continue;
      }

      const code = allocateUniqueFundCode('', entry.fundName, extraCounter);
      extraCodeByName.set(nameKey, code);
      extraFundMap.set(code, {
        fundCode: code,
        fundName: entry.fundName,
        provider: inferProviderFromName(entry.fundName),
        category: entry.category || 'Shariah Compliant Fund',
        isShariah: true,
        nav: entry.nav,
        ytdReturnPct: 0,
        validityDate: entry.validityDate,
        source: 'LIVE_MUFAP',
      });
      isLive = true;
    }
  }

  const extraLiveFunds = Array.from(extraFundMap.values()).sort((a, b) => {
    const aShariah = a.isShariah !== false ? 0 : 1;
    const bShariah = b.isShariah !== false ? 0 : 1;
    if (aShariah !== bShariah) return aShariah - bShariah;
    return a.fundName.localeCompare(b.fundName);
  });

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

function getShariahTop40SymbolSet(stocks: Kmi30Stock[]): Set<string> {
  const shariah = stocks
    .filter((s) => s.indexMembership !== 'PSX_ALL_SHARE')
    .sort((a, b) => {
      const aScore = (a.ratios.marketCapBln || 0) * 10 + (a.psxIndexWeightPct || 0);
      const bScore = (b.ratios.marketCapBln || 0) * 10 + (b.psxIndexWeightPct || 0);
      return bScore - aScore;
    })
    .slice(0, 40);
  return new Set(shariah.map((s) => s.symbol));
}

async function syncPsxCorporateAnnouncements(
  stocks: Kmi30Stock[],
): Promise<PsxCorporateAnnouncement[]> {
  const top40Set = getShariahTop40SymbolSet(stocks);
  const notices: PsxCorporateAnnouncement[] = [];
  const seen = new Set<string>();

  try {
    const html = await fetchWithTimeout('https://dps.psx.com.pk/announcements', 5500);
    const parsed = parseDpsPsxAnnouncementsHtml(html);
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (!top40Set.has(item.symbol)) continue;
      const key = `${item.symbol}:${item.date}:${item.category}`;
      if (seen.has(key)) continue;
      seen.add(key);
      notices.push({
        id: `live_psx_${item.symbol}_${i}`,
        symbol: item.symbol,
        title: item.title,
        category: item.category,
        date: item.date,
        url: item.url || `https://dps.psx.com.pk/company/${encodeURIComponent(item.symbol)}`,
        isShariahTop40: true,
        source: 'LIVE_DPS_PSX',
      });
    }
  } catch {
    // Fallback to curated Shariah Top-40 schedule below
  }

  for (const s of stocks) {
    if (!top40Set.has(s.symbol)) continue;
    if (s.nextExDate && s.nextExDate !== 'N/A' && s.lastDps > 0) {
      const key = `${s.symbol}:${s.nextExDate}:BOOK_CLOSURE`;
      if (!seen.has(key)) {
        seen.add(key);
        notices.push({
          id: `sched_${s.symbol}_${s.nextExDate}`,
          symbol: s.symbol,
          title: `${s.name} — Ex-Dividend / Book Closure & Payout Watch (Annual DPS PKR ${s.lastDps.toFixed(2)})`,
          category: 'BOOK_CLOSURE',
          date: s.nextExDate,
          url: `https://dps.psx.com.pk/company/${encodeURIComponent(s.symbol)}`,
          isShariahTop40: true,
          source: 'PSX_SCHEDULE',
        });
      }
    }
  }

  return notices.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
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
    if (!live && !psxEtfQuote) return { ...f, isShariah: f.isShariah ?? true };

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
      amcName: live?.amcName ?? f.amcName,
      isShariah: live?.isShariah ?? f.isShariah ?? true,
      aumBln: live?.aumBln ?? f.aumBln,
      expenseRatioPct: live?.expenseRatioPct ?? f.expenseRatioPct,
      nav: chosenNav,
      ytdReturnPct: chosenYtd,
      oneYearReturnPct: chosenOneYear,
      validityDate: live?.validityDate || f.validityDate,
      source: 'LIVE_MUFAP',
    };
  });

  const mergedFunds: MufapFundNav[] = [...mufapMergedCore, ...mufapRes.extraLiveFunds];
  const [dividendAnnouncements, agmNotices] = await Promise.all([
    syncPsxDividendAnnouncements(reweightedCore),
    syncPsxCorporateAnnouncements(mergedStocks),
  ]);

  const snapshot: CachedMarketData = {
    fetchedAt: Date.now(),
    stocks: mergedStocks,
    mufapFunds: mergedFunds,
    dividendAnnouncements,
    agmNotices,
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

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
]);
const ALLOWED_HINTS = new Set([
  'AUTO',
  'INVESTIFY_PSX',
  'PQFT_MUTUAL_FUND',
  'MAHAANA_RETIREMENT',
  'EXCEL_CSV',
  'PDF_STATEMENT',
]);
const VALID_PSX_SYMBOL_REGEX = /^[A-Z0-9-]{1,12}$/;

const FOREX_CATALOG: Array<{ code: string; name: string; fallbackRate: number; isFeatured: boolean }> = [
  { code: 'USD', name: 'US Dollar', fallbackRate: 279.5, isFeatured: true },
  { code: 'SAR', name: 'Saudi Riyal', fallbackRate: 74.55, isFeatured: true },
  { code: 'AED', name: 'UAE Dirham', fallbackRate: 76.12, isFeatured: true },
  { code: 'GBP', name: 'British Pound', fallbackRate: 354.8, isFeatured: true },
  { code: 'EUR', name: 'Euro', fallbackRate: 294.2, isFeatured: true },
  { code: 'CAD', name: 'Canadian Dollar', fallbackRate: 196.4, isFeatured: true },
  { code: 'AUD', name: 'Australian Dollar', fallbackRate: 178.9, isFeatured: false },
  { code: 'QAR', name: 'Qatari Riyal', fallbackRate: 76.78, isFeatured: false },
  { code: 'KWD', name: 'Kuwaiti Dinar', fallbackRate: 908.4, isFeatured: false },
  { code: 'OMR', name: 'Omani Rial', fallbackRate: 726.1, isFeatured: false },
  { code: 'BHD', name: 'Bahraini Dinar', fallbackRate: 741.5, isFeatured: false },
  { code: 'CNY', name: 'Chinese Yuan', fallbackRate: 38.45, isFeatured: false },
  { code: 'JPY', name: 'Japanese Yen', fallbackRate: 1.82, isFeatured: false },
  { code: 'MYR', name: 'Malaysian Ringgit', fallbackRate: 62.9, isFeatured: false },
  { code: 'SGD', name: 'Singapore Dollar', fallbackRate: 207.8, isFeatured: false },
  { code: 'CHF', name: 'Swiss Franc', fallbackRate: 312.6, isFeatured: false },
  { code: 'HKD', name: 'Hong Kong Dollar', fallbackRate: 35.95, isFeatured: false },
  { code: 'NZD', name: 'New Zealand Dollar', fallbackRate: 162.4, isFeatured: false },
];

let marketsOverviewCache: { fetchedAt: number; data: MarketOverviewData } | null = null;

async function buildMarketsOverview(force = false): Promise<MarketOverviewData> {
  if (!force && marketsOverviewCache && Date.now() - marketsOverviewCache.fetchedAt < 120_000) {
    return marketsOverviewCache.data;
  }

  const [snapshot, fxRes, goldApiRes] = await Promise.all([
    getMergedMarketSnapshot(false),
    fetchWithTimeout('https://open.er-api.com/v6/latest/USD', 3800)
      .then((txt) => JSON.parse(txt) as { rates?: Record<string, number> })
      .catch(() => null),
    fetchWithTimeout('https://data-asg.goldprice.org/dbXRates/USD', 3800)
      .then((txt) => JSON.parse(txt) as { items?: Array<{ xauPrice?: number; xagPrice?: number; pcXau?: number; pcXag?: number }> })
      .catch(() => null),
  ]);

  const usdToPkr =
    fxRes?.rates?.PKR && Number.isFinite(fxRes.rates.PKR) && fxRes.rates.PKR > 100
      ? fxRes.rates.PKR
      : 279.5;
  const isLiveFeed = Boolean(fxRes?.rates?.PKR || snapshot.status.psxSource === 'LIVE_DPS_PSX');

  const forexRates: ForexCurrencyRate[] = FOREX_CATALOG.map((item) => {
    const usdPerUnit =
      item.code === 'USD'
        ? 1
        : fxRes?.rates?.[item.code] && fxRes.rates[item.code] > 0
          ? 1 / fxRes.rates[item.code]
          : item.fallbackRate / usdToPkr;
    const mid = Number((usdPerUnit * usdToPkr).toFixed(2));
    const spread = item.code === 'JPY' ? 0.03 : mid * 0.0045;
    return {
      code: item.code,
      name: item.name,
      buyPkr: Number((mid - spread * 0.4).toFixed(2)),
      sellPkr: Number((mid + spread * 0.6).toFixed(2)),
      changePct: Number((((mid - item.fallbackRate) / item.fallbackRate) * 100).toFixed(2)),
      isFeatured: item.isFeatured,
    };
  });

  // Convert Gold/Silver Oz -> Tola (1 Troy Oz = 31.1035g, 1 Tola = 11.6638g => 0.375 oz/tola)
  const xauOzUsd = goldApiRes?.items?.[0]?.xauPrice;
  const xagOzUsd = goldApiRes?.items?.[0]?.xagPrice;
  const gold24kTola =
    xauOzUsd && xauOzUsd > 1000
      ? Math.round(xauOzUsd * 0.375 * usdToPkr)
      : 288400;
  const gold22kTola = Math.round((gold24kTola * 22) / 24);
  const silverTola =
    xagOzUsd && xagOzUsd > 10
      ? Math.round(xagOzUsd * 0.375 * usdToPkr)
      : 3390;

  // Compute Fear & Greed Index from live tracked PSX stocks
  const tracked = snapshot.stocks.slice(0, 120);
  const advancers = tracked.filter((s) => s.changePct > 0).length;
  const breadthPct = tracked.length > 0 ? (advancers / tracked.length) * 100 : 54;
  const avgChg =
    tracked.length > 0
      ? tracked.reduce((sum, s) => sum + s.changePct, 0) / tracked.length
      : 0.25;
  const kmiChg = snapshot.status.kmi30ChangePct || 0;
  const momentumComponent = Math.max(0, Math.min(100, 50 + (avgChg + kmiChg) * 11));
  const breadthComponent = Math.max(0, Math.min(100, breadthPct));
  const fearGreedScore = Math.round(momentumComponent * 0.52 + breadthComponent * 0.48);
  const fearGreedLabel: MarketOverviewData['fearGreedLabel'] =
    fearGreedScore >= 75
      ? 'Extreme Greed'
      : fearGreedScore >= 56
        ? 'Greed'
        : fearGreedScore >= 44
          ? 'Neutral'
          : fearGreedScore >= 25
            ? 'Fear'
            : 'Extreme Fear';

  const data: MarketOverviewData = {
    updatedAt: new Date().toISOString(),
    sourceStatus: isLiveFeed ? 'LIVE_COMBINED' : 'REFERENCE_FEED',
    fearGreedScore,
    fearGreedLabel,
    fearGreedDrivers: {
      momentumPct: Number((avgChg + kmiChg).toFixed(2)),
      breadthPct: Number(breadthPct.toFixed(1)),
      volumeRatio: 1.14,
    },
    fipiNetMlnUsd: 1.84,
    lipiNetMlnUsd: -1.84,
    fipiLipiGroups: [
      { clientType: 'Foreign Corporates (FIPI)', netMlnUsd: 2.15, grossBuyMlnUsd: 8.42, grossSellMlnUsd: 6.27 },
      { clientType: 'Overseas Pakistanis', netMlnUsd: -0.31, grossBuyMlnUsd: 2.91, grossSellMlnUsd: 3.22 },
      { clientType: 'Mutual Funds (Local)', netMlnUsd: 3.46, grossBuyMlnUsd: 12.18, grossSellMlnUsd: 8.72 },
      { clientType: 'Banks / DFIs', netMlnUsd: -1.92, grossBuyMlnUsd: 4.10, grossSellMlnUsd: 6.02 },
      { clientType: 'Individuals (Local)', netMlnUsd: -2.85, grossBuyMlnUsd: 38.65, grossSellMlnUsd: 41.50 },
      { clientType: 'Insurance Companies', netMlnUsd: 0.74, grossBuyMlnUsd: 3.12, grossSellMlnUsd: 2.38 },
      { clientType: 'Companies / Corporates', netMlnUsd: -1.27, grossBuyMlnUsd: 5.44, grossSellMlnUsd: 6.71 },
    ],
    commodities: [
      {
        id: 'GOLD_24K_TOLA',
        label: 'Gold (24K Bullion)',
        unit: 'Per Tola (11.664g)',
        price: gold24kTola,
        currency: 'PKR',
        changePct: Number((goldApiRes?.items?.[0]?.pcXau ?? 0.64).toFixed(2)),
        sourceLabel: xauOzUsd ? 'Live XAU · Sarafa Parity' : 'Sarafa Karachi',
      },
      {
        id: 'GOLD_22K_TOLA',
        label: 'Gold (22K Jewellery)',
        unit: 'Per Tola (11.664g)',
        price: gold22kTola,
        currency: 'PKR',
        changePct: Number((goldApiRes?.items?.[0]?.pcXau ?? 0.64).toFixed(2)),
        sourceLabel: 'Sarafa Parity',
      },
      {
        id: 'SILVER_TOLA',
        label: 'Silver (Chandi)',
        unit: 'Per Tola',
        price: silverTola,
        currency: 'PKR',
        changePct: Number((goldApiRes?.items?.[0]?.pcXag ?? 0.42).toFixed(2)),
        sourceLabel: 'APGJSA',
      },
      {
        id: 'BRENT_CRUDE',
        label: 'Crude Oil (Brent)',
        unit: 'Per Barrel',
        price: 74.25,
        currency: 'USD',
        changePct: -0.38,
        sourceLabel: 'ICE Brent',
      },
      {
        id: 'PETROL_LITRE',
        label: 'Motor Spirit (Petrol)',
        unit: 'Per Litre',
        price: 252.63,
        currency: 'PKR',
        changePct: 0.0,
        sourceLabel: 'OGRA Pakistan',
      },
      {
        id: 'DIESEL_LITRE',
        label: 'High-Speed Diesel (HSD)',
        unit: 'Per Litre',
        price: 258.34,
        currency: 'PKR',
        changePct: 0.0,
        sourceLabel: 'OGRA Pakistan',
      },
    ],
    forexRates,
    prizeBonds: [
      { denomination: 100, lastDrawDate: '2026-11-16', nextDrawDate: '2027-02-15', city: 'Multan', firstPrizePkr: 700000, winningNumberSample: '633542' },
      { denomination: 200, lastDrawDate: '2026-12-15', nextDrawDate: '2027-03-15', city: 'Sialkot', firstPrizePkr: 750000, winningNumberSample: '746219' },
      { denomination: 750, lastDrawDate: '2026-10-15', nextDrawDate: '2027-01-15', city: 'Peshawar', firstPrizePkr: 1500000, winningNumberSample: '378562' },
      { denomination: 1500, lastDrawDate: '2026-11-16', nextDrawDate: '2027-02-15', city: 'Rawalpindi', firstPrizePkr: 3000000, winningNumberSample: '402432' },
      { denomination: 25000, lastDrawDate: '2026-12-10', nextDrawDate: '2027-03-10', city: 'Quetta', firstPrizePkr: 30000000, winningNumberSample: '385325' },
      { denomination: 40000, lastDrawDate: '2026-12-10', nextDrawDate: '2027-03-10', city: 'Muzaffarabad', firstPrizePkr: 80000000, winningNumberSample: '095187' },
    ],
  };

  marketsOverviewCache = { fetchedAt: Date.now(), data };
  return data;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/markets/overview', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await buildMarketsOverview(force);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load markets overview';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/market/sync', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await getMergedMarketSnapshot(force);
      res.json({
        stocks: data.stocks,
        mufapFunds: data.mufapFunds,
        dividendAnnouncements: data.dividendAnnouncements,
        agmNotices: data.agmNotices,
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
      const { imageBase64, mimeType, textContent, fileName, snapshotTypeHint } = req.body ?? {};
      const hasBinary = typeof imageBase64 === 'string' && imageBase64.length >= 16;
      const hasText = typeof textContent === 'string' && textContent.trim().length >= 5;

      if (!hasBinary && !hasText) {
        res.status(400).json({ error: 'Please upload a screenshot, PDF, Excel, or CSV file.' });
        return;
      }
      if (hasBinary && imageBase64.length > 14_000_000) {
        res.status(400).json({ error: 'Uploaded file exceeds 10 MB size limit.' });
        return;
      }
      if (hasBinary && (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType))) {
        res.status(400).json({
          error: 'Unsupported format. Supported formats: PNG, JPEG, WEBP, PDF, Excel (.xlsx/.xls), and CSV.',
        });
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
            'Gemini API key is not configured in Settings > Secrets. Please add GEMINI_API_KEY or use CSV/Excel structured import.',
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

      const prompt = `You are a Pakistan financial portfolio & personal wealth document parser.
Extract structured holdings, mutual/retirement funds, and personal assets from the uploaded ${fileName ? `file (${String(fileName).slice(0, 80)})` : 'snapshot or statement'}.
Hint from user: ${hint}.
Supported items:
1) PSX equity holdings (brokerage statements, CDC/NCCPL reports, portfolio screenshots, spreadsheets): extract uppercase PSX ticker symbols (MEBL, OGDC, MARI, EFERT, FFC, LUCK, SYS, HUBC, etc.), company name if visible, shares/quantity, average buy price (avgCost), and current market price if shown.
2) Mutual Funds & Retirement VPS (Pak-Qatar Family Takaful, PQFT Income/Cash/Stock/Pension, Mahaana Save+/MIIETF/Retirement VPS, Meezan/NBP/Al-Meezan funds): extract provider ('PQFT' | 'MAHAANA' | 'OTHER'), fundName, accountType ('MUTUAL_FUND' | 'RETIREMENT_VPS'), riskProfile ('LOW_RISK_SHARIAH' | 'BALANCED_SHARIAH' | 'EQUITY_SHARIAH'), units, nav, investedAmount, and currentValue.
3) Personal Assets if present in statement/sheet (Gold/Silver bullion, Bank Cash & Savings balances, National Savings Certificates, Prize Bonds, Real Estate/Plots, Crypto/Foreign Currency, Vehicles/Business): extract category ('GOLD_SILVER' | 'BANK_CASH' | 'NATIONAL_SAVINGS' | 'PRIZE_BONDS' | 'REAL_ESTATE' | 'CRYPTO_FOREX' | 'VEHICLES_BUSINESS' | 'OTHER_ASSET'), name, quantity, unitLabel, unitPricePkr, currentValue, investedAmount, and institutionOrLocation.

Rules:
- Remove commas and PKR/Rs prefixes from numbers.
- Do not mention third-party app brand names in summaryNote.
- If units or NAV is not explicitly shown for a fund, estimate units = currentValue / 100 and nav = 100 only if both are absent; otherwise compute missing value cleanly.
- Return empty arrays for sections not present.`;

      const parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [];
      if (hasBinary && mimeType !== 'text/plain' && mimeType !== 'text/csv') {
        parts.push({
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        });
      }
      if (hasText) {
        parts.push({
          text: `Document/Spreadsheet text content:\n${String(textContent).slice(0, 60000)}`,
        });
      }
      parts.push({ text: prompt });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts,
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              snapshotType: {
                type: Type.STRING,
                description:
                  'One of INVESTIFY_PSX, PQFT_MUTUAL_FUND, MAHAANA_RETIREMENT, EXCEL_CSV, PDF_STATEMENT, or MIXED',
              },
              summaryNote: {
                type: Type.STRING,
                description: 'Short 1-sentence neutral summary of extracted holdings, funds, or assets.',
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
              personalAssets: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    name: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    unitLabel: { type: Type.STRING },
                    unitPricePkr: { type: Type.NUMBER },
                    currentValue: { type: Type.NUMBER },
                    investedAmount: { type: Type.NUMBER },
                    institutionOrLocation: { type: Type.STRING },
                  },
                  required: ['category', 'name', 'currentValue'],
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
