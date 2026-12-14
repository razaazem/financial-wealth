import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { DEMO_HOLDINGS, KMI30_MAP } from '../data/kmi30Universe';
import {
  parseSpreadsheetArrayBuffer,
  parseStructuredTabularRows,
  resolveImportedHoldingsMerge,
} from './fileImportParsers';

test('parseStructuredTabularRows extracts PSX stocks, mutual funds, and personal assets from tabular data', () => {
  const rows = [
    ['Category', 'Symbol', 'Name', 'Shares', 'Avg Cost', 'Current Price', 'Invested', 'Current Value'],
    ['PSX Stock', 'MEBL', 'Meezan Bank Limited', 950, 212, 245, '', ''],
    ['Mutual Fund', 'PQFT', 'Pak-Qatar Family Takaful', 4042.1, 98.96, 100, 400000, 404210],
    ['Gold', '', '24K Gold Bullion Bar', 3, '', 285000, 750000, 855000],
    ['Bank Cash', '', 'Meezan Bank Asaan Account', 1, '', 320000, 320000, 320000],
  ];

  const parsed = parseStructuredTabularRows(rows, KMI30_MAP, 'WealthExport.csv');
  assert.equal(parsed.holdings.length, 1);
  assert.equal(parsed.holdings[0].symbol, 'MEBL');
  assert.equal(parsed.holdings[0].shares, 950);

  assert.equal(parsed.funds.length, 1);
  assert.equal(parsed.funds[0].provider, 'PQFT');
  assert.equal(parsed.funds[0].units, 4042.1);

  assert.equal(parsed.personalAssets?.length, 2);
  assert.equal(parsed.personalAssets?.[0].category, 'GOLD_SILVER');
  assert.equal(parsed.personalAssets?.[1].category, 'BANK_CASH');
});

test('parseSpreadsheetArrayBuffer parses multi-sheet Excel workbooks (.xlsx)', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Symbol', 'Shares', 'Avg Cost'],
    ['FFC', 400, 310],
    ['SYS', 250, 480],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'PSX');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const { extraction, rawPreviewText } = parseSpreadsheetArrayBuffer(buf, KMI30_MAP, 'Book.xlsx');
  assert.equal(extraction.holdings.length, 2);
  assert.equal(extraction.holdings[0].symbol, 'FFC');
  assert.equal(extraction.holdings[1].shares, 250);
  assert.match(rawPreviewText, /FFC/);
});

test('resolveImportedHoldingsMerge prevents double-counting with REPLACE_TOTAL vs ADD_NEW_ONLY vs SKIP', () => {
  let seq = 0;
  const existingMebl = DEMO_HOLDINGS.find((h) => h.symbol === 'MEBL')!; // 850 shares held

  const res = resolveImportedHoldingsMerge({
    existingHoldings: DEMO_HOLDINGS,
    portfolioId: 'default',
    ownerId: 'demo',
    universeMap: KMI30_MAP,
    generateId: (p) => `${p}_${++seq}`,
    items: [
      {
        // User uploaded full portfolio screenshot showing MEBL now has 1,000 total (bought +150 today) -> must NOT become 1,850!
        draft: { symbol: 'MEBL', shares: 1000, avgCost: 215 },
        resolution: 'REPLACE_TOTAL',
      },
      {
        // User bought 200 new shares of OGDC in a trade confirmation -> ADD_NEW_ONLY adds +200 onto existing
        draft: { symbol: 'OGDC', shares: 200, avgCost: 190 },
        resolution: 'ADD_NEW_ONLY',
      },
      {
        // Skip HUBC row
        draft: { symbol: 'HUBC', shares: 500, avgCost: 120 },
        resolution: 'SKIP',
      },
    ],
  });

  const meblOut = res.upsertedHoldings.find((h) => h.symbol === 'MEBL');
  assert.equal(meblOut?.shares, 1000);

  const ogdcExisting = DEMO_HOLDINGS.find((h) => h.symbol === 'OGDC')!;
  const ogdcOut = res.upsertedHoldings.find((h) => h.symbol === 'OGDC');
  assert.equal(ogdcOut?.shares, ogdcExisting.shares + 200);

  assert.equal(res.upsertedHoldings.some((h) => h.symbol === 'HUBC'), false);
  assert.equal(res.syncedTotalCount, 1);
  assert.equal(res.addedSharesCount, 1);
  assert.equal(res.skippedCount, 1);
});
