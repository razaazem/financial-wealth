import * as XLSX from 'xlsx';
import type {
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  ExtractedPersonalAssetDraft,
  HoldingImportResolution,
  HoldingSource,
  Kmi30Stock,
  PersonalAssetCategory,
  PsxHolding,
  SnapshotExtractionResponse,
} from '../types/portfolio';

function cleanNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val !== 'string') return 0;
  const cleaned = val.replace(/PKR|RS\.?|USD|,|\s+/gi, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function inferAssetCategory(text: string): PersonalAssetCategory {
  const lower = text.toLowerCase();
  if (lower.includes('gold') || lower.includes('silver') || lower.includes('tola')) return 'GOLD_SILVER';
  if (lower.includes('prize bond')) return 'PRIZE_BONDS';
  if (lower.includes('national saving') || lower.includes('behbood') || lower.includes('defence')) {
    return 'NATIONAL_SAVINGS';
  }
  if (lower.includes('bank') || lower.includes('cash') || lower.includes('saving account') || lower.includes('current account')) {
    return 'BANK_CASH';
  }
  if (lower.includes('plot') || lower.includes('house') || lower.includes('property') || lower.includes('real estate') || lower.includes('dha') || lower.includes('bahria')) {
    return 'REAL_ESTATE';
  }
  if (lower.includes('usd') || lower.includes('aed') || lower.includes('crypto') || lower.includes('usdt') || lower.includes('btc')) {
    return 'CRYPTO_FOREX';
  }
  if (lower.includes('car') || lower.includes('vehicle') || lower.includes('business')) {
    return 'VEHICLES_BUSINESS';
  }
  return 'OTHER_ASSET';
}

export function parseStructuredTabularRows(
  rows: unknown[][],
  universeMap: Record<string, Kmi30Stock>,
  sourceLabel = 'Tabular File',
): SnapshotExtractionResponse {
  const holdings: ExtractedHoldingDraft[] = [];
  const funds: ExtractedFundDraft[] = [];
  const personalAssets: ExtractedPersonalAssetDraft[] = [];

  if (rows.length === 0) {
    return {
      snapshotType: 'EXCEL_CSV',
      summaryNote: `No rows found in ${sourceLabel}.`,
      holdings,
      funds,
      personalAssets,
    };
  }

  let headerRowIdx = -1;
  let colSymbol = -1;
  let colName = -1;
  let colShares = -1;
  let colAvgCost = -1;
  let colPrice = -1;
  let colInvested = -1;
  let colValue = -1;
  let colCategory = -1;

  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const row = rows[i] || [];
    const norm = row.map(normalizeHeader);
    const hasSym = norm.findIndex((h) => ['symbol', 'ticker', 'scrip', 'stock', 'code'].includes(h));
    const hasShares = norm.findIndex((h) => ['shares', 'qty', 'quantity', 'units', 'volume'].includes(h));
    const hasName = norm.findIndex((h) => ['name', 'asset', 'fund', 'fundname', 'title', 'description'].includes(h));
    if (hasSym >= 0 || (hasName >= 0 && (hasShares >= 0 || norm.some((h) => h.includes('value') || h.includes('amount'))))) {
      headerRowIdx = i;
      colSymbol = hasSym;
      colName = hasName;
      colShares = hasShares;
      colAvgCost = norm.findIndex((h) =>
        ['avgcost', 'averagecost', 'buyprice', 'cost', 'purchaseprice', 'avgprice'].includes(h),
      );
      colPrice = norm.findIndex((h) =>
        ['currentprice', 'price', 'ltp', 'nav', 'rate', 'marketprice'].includes(h),
      );
      colInvested = norm.findIndex((h) => ['invested', 'investedamount', 'costbasis', 'principal'].includes(h));
      colValue = norm.findIndex((h) => ['currentvalue', 'marketvalue', 'value', 'amount', 'balance', 'total'].includes(h));
      colCategory = norm.findIndex((h) => ['category', 'type', 'assetclass', 'class'].includes(h));
      break;
    }
  }

  const startIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === null || c === undefined || String(c).trim() === '')) continue;

    if (headerRowIdx >= 0) {
      const symRaw = colSymbol >= 0 ? String(row[colSymbol] ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
      const nameRaw = colName >= 0 ? String(row[colName] ?? '').trim() : '';
      const catRaw = colCategory >= 0 ? String(row[colCategory] ?? '').trim() : '';
      const shares = colShares >= 0 ? cleanNumber(row[colShares]) : 0;
      const avgCost = colAvgCost >= 0 ? cleanNumber(row[colAvgCost]) : 0;
      const price = colPrice >= 0 ? cleanNumber(row[colPrice]) : 0;
      const invested = colInvested >= 0 ? cleanNumber(row[colInvested]) : 0;
      const value = colValue >= 0 ? cleanNumber(row[colValue]) : 0;

      const catLower = catRaw.toLowerCase();
      const combinedLabel = `${catLower} ${nameRaw} ${symRaw}`.toLowerCase();
      const isExplicitPersonalAsset =
        catLower.includes('gold') ||
        catLower.includes('silver') ||
        catLower.includes('bank') ||
        catLower.includes('cash') ||
        catLower.includes('real estate') ||
        catLower.includes('property') ||
        catLower.includes('prize bond') ||
        catLower.includes('national saving') ||
        catLower.includes('crypto') ||
        catLower.includes('vehicle');

      if (
        !isExplicitPersonalAsset &&
        (catLower.includes('fund') ||
          catLower.includes('vps') ||
          combinedLabel.includes('mutual fund') ||
          combinedLabel.includes('pension fund') ||
          combinedLabel.includes('vps') ||
          combinedLabel.includes('takaful') ||
          combinedLabel.includes('mahaana') ||
          (combinedLabel.includes('meezan') && combinedLabel.includes('cash fund')))
      ) {
        if (unitsOrValPresent(shares, value, invested)) {
          const provider = combinedLabel.includes('mahaana')
            ? 'MAHAANA'
            : combinedLabel.includes('pak-qatar') || combinedLabel.includes('pqft')
              ? 'PQFT'
              : 'OTHER';
          const units = shares > 0 ? shares : price > 0 && value > 0 ? value / price : 0;
          const nav = price > 0 ? price : units > 0 && value > 0 ? value / units : 100;
          const currentValue = value > 0 ? value : units * nav;
          funds.push({
            provider,
            fundName: nameRaw || symRaw || 'Imported Shariah Fund',
            accountType: combinedLabel.includes('vps') || combinedLabel.includes('retirement') || combinedLabel.includes('pension')
              ? 'RETIREMENT_VPS'
              : 'MUTUAL_FUND',
            riskProfile: combinedLabel.includes('equity') ? 'EQUITY_SHARIAH' : 'LOW_RISK_SHARIAH',
            units: Number(units.toFixed(4)),
            nav: Number(nav.toFixed(4)),
            investedAmount: Number((invested > 0 ? invested : currentValue).toFixed(2)),
            currentValue: Number(currentValue.toFixed(2)),
          });
          continue;
        }
      }

      if (
        !symRaw ||
        isExplicitPersonalAsset ||
        catLower.includes('bond') ||
        (!universeMap[symRaw] && nameRaw && !symRaw.match(/^[A-Z0-9]{2,8}$/))
      ) {
        const assetVal = value > 0 ? value : shares * price;
        if (assetVal > 0 && (nameRaw || catRaw)) {
          personalAssets.push({
            category: inferAssetCategory(`${catRaw} ${nameRaw}`),
            name: nameRaw || catRaw,
            quantity: shares > 0 ? shares : 1,
            unitLabel: catRaw.toLowerCase().includes('gold') ? 'Tola' : 'Unit',
            unitPricePkr: price > 0 ? price : assetVal,
            currentValue: assetVal,
            investedAmount: invested > 0 ? invested : assetVal,
            institutionOrLocation: '',
          });
          continue;
        }
      }

      if (symRaw && symRaw !== 'TOTAL' && shares > 0) {
        const quote = universeMap[symRaw];
        const resolvedPrice = price > 0 ? price : quote?.price ?? avgCost;
        const resolvedCost = avgCost > 0 ? avgCost : resolvedPrice;
        holdings.push({
          symbol: symRaw,
          name: quote?.name || nameRaw || symRaw,
          shares,
          avgCost: Number(resolvedCost.toFixed(2)),
          currentPrice: Number(resolvedPrice.toFixed(2)),
        });
      }
    } else {
      // Fallback headerless format: SYMBOL, SHARES, AVG_COST, PRICE
      const sym = String(row[0] ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (!sym || sym === 'SYMBOL' || sym === 'TICKER') continue;
      const nums = row.slice(1).map(cleanNumber).filter((n) => n > 0);
      if (nums.length === 0) continue;
      const quote = universeMap[sym];
      const shares = nums[0];
      const avgCost = nums[1] ?? quote?.price ?? 0;
      const currentPrice = nums[2] ?? quote?.price ?? avgCost;
      holdings.push({
        symbol: sym,
        name: quote?.name ?? sym,
        shares,
        avgCost,
        currentPrice,
      });
    }
  }

  return {
    snapshotType: 'EXCEL_CSV',
    summaryNote: `Parsed ${holdings.length} stocks, ${funds.length} funds, and ${personalAssets.length} personal assets from ${sourceLabel}.`,
    holdings,
    funds,
    personalAssets,
  };
}

function unitsOrValPresent(units: number, val: number, inv: number): boolean {
  return units > 0 || val > 0 || inv > 0;
}

export function parseSpreadsheetArrayBuffer(
  buffer: ArrayBuffer,
  universeMap: Record<string, Kmi30Stock>,
  fileName = 'Portfolio.xlsx',
): { extraction: SnapshotExtractionResponse; rawPreviewText: string } {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const combinedHoldings: ExtractedHoldingDraft[] = [];
  const combinedFunds: ExtractedFundDraft[] = [];
  const combinedAssets: ExtractedPersonalAssetDraft[] = [];
  const previewChunks: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    const parsed = parseStructuredTabularRows(rows, universeMap, `${fileName} (${sheetName})`);
    combinedHoldings.push(...parsed.holdings);
    combinedFunds.push(...parsed.funds);
    if (parsed.personalAssets) combinedAssets.push(...parsed.personalAssets);
    const csv = XLSX.utils.sheet_to_csv(sheet);
    if (csv.trim()) {
      previewChunks.push(`--- Sheet: ${sheetName} ---\n${csv.slice(0, 6000)}`);
    }
  }

  return {
    extraction: {
      snapshotType: 'EXCEL_CSV',
      summaryNote: `Parsed ${workbook.SheetNames.length} sheet(s) from ${fileName}: ${combinedHoldings.length} stocks, ${combinedFunds.length} funds, ${combinedAssets.length} personal assets.`,
      holdings: combinedHoldings,
      funds: combinedFunds,
      personalAssets: combinedAssets,
    },
    rawPreviewText: previewChunks.join('\n\n'),
  };
}

export interface HoldingImportMergeItem {
  draft: ExtractedHoldingDraft;
  resolution: HoldingImportResolution;
}

export function resolveImportedHoldingsMerge(params: {
  existingHoldings: PsxHolding[];
  items: HoldingImportMergeItem[];
  portfolioId: string;
  ownerId: string;
  universeMap: Record<string, Kmi30Stock>;
  source?: HoldingSource;
  generateId: (prefix: string) => string;
}): {
  upsertedHoldings: PsxHolding[];
  createdCount: number;
  syncedTotalCount: number;
  addedSharesCount: number;
  skippedCount: number;
} {
  const {
    existingHoldings,
    items,
    portfolioId,
    ownerId,
    universeMap,
    source = 'INVESTIFY_SNAP',
    generateId,
  } = params;

  const bySymbol = new Map<string, PsxHolding>();
  for (const h of existingHoldings) {
    if ((h.portfolioId || 'default') === portfolioId) {
      bySymbol.set(h.symbol.trim().toUpperCase(), h);
    }
  }

  const upsertedMap = new Map<string, PsxHolding>();
  let createdCount = 0;
  let syncedTotalCount = 0;
  let addedSharesCount = 0;
  let skippedCount = 0;

  for (const { draft, resolution } of items) {
    const sym = draft.symbol.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!sym || draft.shares <= 0 || resolution === 'SKIP') {
      skippedCount += 1;
      continue;
    }

    const existing = upsertedMap.get(sym) ?? bySymbol.get(sym);
    const quote = universeMap[sym];
    const livePrice =
      quote?.price ??
      (draft.currentPrice && draft.currentPrice > 0 ? draft.currentPrice : draft.avgCost);
    const incomingAvgCost = draft.avgCost > 0 ? draft.avgCost : livePrice;

    if (!existing) {
      const created: PsxHolding = {
        id: generateId(`hold_${sym}`),
        ownerId,
        portfolioId,
        symbol: sym,
        name: quote?.name || draft.name || sym,
        sector: quote?.sector || 'PSX Equity',
        shariahCategory: quote?.shariahCategory || 'Other Shariah',
        shares: Number(draft.shares.toFixed(4)),
        avgCost: Number(incomingAvgCost.toFixed(2)),
        currentPrice: Number(livePrice.toFixed(2)),
        isKmi30: Boolean(quote),
        source,
      };
      upsertedMap.set(sym, created);
      createdCount += 1;
      continue;
    }

    if (resolution === 'ADD_NEW_ONLY') {
      const nextShares = Number((existing.shares + draft.shares).toFixed(4));
      const weightedAvg =
        nextShares > 0
          ? (existing.shares * existing.avgCost + draft.shares * incomingAvgCost) / nextShares
          : existing.avgCost;
      const updated: PsxHolding = {
        ...existing,
        portfolioId: existing.portfolioId || portfolioId,
        shares: nextShares,
        avgCost: Number(weightedAvg.toFixed(2)),
        currentPrice: Number(livePrice.toFixed(2)),
        source,
      };
      upsertedMap.set(sym, updated);
      addedSharesCount += 1;
    } else {
      // REPLACE_TOTAL: Snapshot/statement reflects full current balance — prevent double-counting already held shares
      const nextShares = Number(draft.shares.toFixed(4));
      const updated: PsxHolding = {
        ...existing,
        portfolioId: existing.portfolioId || portfolioId,
        shares: nextShares,
        avgCost: Number((draft.avgCost > 0 ? draft.avgCost : existing.avgCost).toFixed(2)),
        currentPrice: Number(livePrice.toFixed(2)),
        source,
      };
      upsertedMap.set(sym, updated);
      syncedTotalCount += 1;
    }
  }

  return {
    upsertedHoldings: Array.from(upsertedMap.values()),
    createdCount,
    syncedTotalCount,
    addedSharesCount,
    skippedCount,
  };
}
