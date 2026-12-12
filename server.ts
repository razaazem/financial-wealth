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

async function syncPsxLiveQuotes(): Promise<{
  quotesMap: Map<
    string,
    {
      price: number;
      changePct: number;
      peRatio: number | null;
      dividendYieldPct: number | null;
      marketCapBln: number | null;
      volume: number;
    }
  >;
  indices: PsxIndexQuote[];
  kmi30Points: number;
  kmi30ChangePct: number;
  kse100Points: number;
  kse100ChangePct: number;
  isLive: boolean;
}> {
  const quotesMap = new Map<
    string,
    {
      price: number;
      changePct: number;
      peRatio: number | null;
      dividendYieldPct: number | null;
      marketCapBln: number | null;
      volume: number;
    }
  >();
  const indexMap = new Map<PsxIndexCode, PsxIndexQuote>(
    DEFAULT_PSX_INDICES.map((item) => [item.code, { ...item }]),
  );
  let isLive = false;

  try {
    const html = await fetchWithTimeout('https://dps.psx.com.pk/screener', 7000);
    const $ = cheerio.load(html);
    $('table tbody tr').each((_, row) => {
      const cells = $(row).find('td');
      if (cells.length >= 11) {
        const symbol = $(cells[0]).text().trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
        const marketCapRaw = parseNumber($(cells[3]).attr('data-order') || $(cells[3]).text());
        const current = parseNumber($(cells[4]).attr('data-order') || $(cells[4]).text());
        const changePct = parseNumber($(cells[5]).attr('data-order') || $(cells[5]).text()) ?? 0;
        const peRatio = parseNumber($(cells[7]).attr('data-order') || $(cells[7]).text());
        const dividendYieldPct = parseNumber($(cells[8]).attr('data-order') || $(cells[8]).text());
        const volume = parseNumber($(cells[10]).attr('data-order') || $(cells[10]).text()) ?? 0;

        if (symbol && current !== null && current > 0) {
          quotesMap.set(symbol, {
            price: Number(current.toFixed(2)),
            changePct: Number(changePct.toFixed(2)),
            peRatio: peRatio !== null && peRatio > 0 ? Number(peRatio.toFixed(2)) : null,
            dividendYieldPct:
              dividendYieldPct !== null && dividendYieldPct >= 0
                ? Number(dividendYieldPct.toFixed(2))
                : null,
            marketCapBln:
              marketCapRaw !== null && marketCapRaw > 0
                ? Number((marketCapRaw / 1_000_000_000).toFixed(1))
                : null,
            volume: Math.round(volume),
          });
        }
      }
    });
    if (quotesMap.size > 5) {
      isLive = true;
    }
  } catch {
    // Graceful fallback when upstream DPS PSX is unreachable
  }

  try {
    const idxHtml = await fetchWithTimeout('https://dps.psx.com.pk/indices', 5000);
    const $ = cheerio.load(idxHtml);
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
  } catch {
    // Keep reference index snapshot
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

async function syncMufapLiveNavs(): Promise<{
  navMap: Map<string, { nav: number; ytdReturnPct: number; validityDate: string }>;
  isLive: boolean;
}> {
  const navMap = new Map<string, { nav: number; ytdReturnPct: number; validityDate: string }>();
  let isLive = false;

  const tabs = [
    'https://www.mufap.com.pk/nav_returns_performance.php?tab=01',
    'https://www.mufap.com.pk/nav_returns_performance.php?tab=04',
  ];

  for (const url of tabs) {
    try {
      const html = await fetchWithTimeout(url, 6000);
      const $ = cheerio.load(html);
      $('table tbody tr').each((_, row) => {
        const cells = $(row).find('td');
        if (cells.length >= 6) {
          const fundNameText = $(cells[0]).text().trim().toLowerCase();
          const nav = parseNumber($(cells[3]).text());
          const validityDate = $(cells[4]).text().trim();
          const ytd = parseNumber($(cells[5]).text()) ?? 0;

          if (nav === null || nav <= 0) return;

          if (fundNameText.includes('pak-qatar') && fundNameText.includes('income')) {
            navMap.set('PQIIF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('pak-qatar') && fundNameText.includes('cash')) {
            navMap.set('PQICF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('mahaana') && fundNameText.includes('cash')) {
            navMap.set('MICF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('mahaana') && fundNameText.includes('etf')) {
            navMap.set('MIIETF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('mahaana') && fundNameText.includes('money market')) {
            navMap.set('MAHAANA_VPS_MM', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('mahaana') && fundNameText.includes('equity')) {
            navMap.set('MAHAANA_VPS_EQ', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('meezan islamic fund')) {
            navMap.set('MIF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('meezan cash fund')) {
            navMap.set('MCF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (fundNameText.includes('nbp islamic stock fund')) {
            navMap.set('NBP_ISF', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (
            fundNameText.includes('meezan tahaffuz pension') &&
            fundNameText.includes('money market')
          ) {
            navMap.set('MTPF_MM', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (
            fundNameText.includes('meezan tahaffuz pension') &&
            fundNameText.includes('equity')
          ) {
            navMap.set('MTPF_EQ', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          } else if (
            fundNameText.includes('nbp islamic pension') &&
            fundNameText.includes('money market')
          ) {
            navMap.set('NBP_IPF_MM', { nav, ytdReturnPct: ytd, validityDate });
            isLive = true;
          }
        }
      });
    } catch {
      // Fallback to MUFAP reference NAVs
    }
  }

  return { navMap, isLive };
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

  // Merge upcoming payout calendar from tracked PSX Shariah stocks
  for (const s of stocks) {
    if (s.lastDps > 0 && s.nextExDate) {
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

  const mergedWithLiveCaps: Kmi30Stock[] = KMI30_UNIVERSE.map((stock) => {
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
    return {
      ...stock,
      price: live.price,
      change: changeAbs,
      changePct: live.changePct,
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

  const totalUniverseCap = mergedWithLiveCaps.reduce(
    (sum, s) => sum + Math.max(0, s.ratios.marketCapBln),
    0,
  );
  const mergedStocks: Kmi30Stock[] =
    psxRes.isLive && totalUniverseCap > 0
      ? mergedWithLiveCaps.map((s) => ({
          ...s,
          psxIndexWeightPct: Number(((s.ratios.marketCapBln / totalUniverseCap) * 100).toFixed(2)),
        }))
      : mergedWithLiveCaps;

  const mergedFunds: MufapFundNav[] = MUFAP_REFERENCE_FUNDS.map((f) => {
    const live = mufapRes.navMap.get(f.fundCode);
    if (!live) return f;
    return {
      ...f,
      nav: live.nav,
      ytdReturnPct: live.ytdReturnPct !== 0 ? live.ytdReturnPct : f.ytdReturnPct,
      validityDate: live.validityDate || f.validityDate,
      source: 'LIVE_MUFAP',
    };
  });

  const dividendAnnouncements = await syncPsxDividendAnnouncements(mergedStocks);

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
    },
  };

  marketCache = snapshot;
  return snapshot;
}

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_HINTS = new Set(['AUTO', 'INVESTIFY_PSX', 'PQFT_MUTUAL_FUND', 'MAHAANA_RETIREMENT']);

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
