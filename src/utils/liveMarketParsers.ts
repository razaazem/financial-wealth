import * as cheerio from 'cheerio';

export interface ParsedPsxScreenerQuote {
  symbol: string;
  sectorCode: string;
  sectorName: string;
  listedIn: string;
  marketCapBln: number | null;
  price: number;
  changePct: number;
  oneYearChangePct: number | null;
  peRatio: number | null;
  dividendYieldPct: number | null;
  freeFloatMln: number | null;
  volume: number;
}

export interface ParsedPsxCompanyQuote {
  symbol: string;
  name: string;
  sectorName: string;
  price: number;
  change: number;
  changePct: number;
  high52w: number | null;
  low52w: number | null;
  volume: number;
}

export interface ParsedMufapNavEntry {
  fundName: string;
  category?: string;
  nav: number;
  validityDate: string; // ISO YYYY-MM-DD
  oneYearReturnPct: number | null;
  sourceLabel: string;
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function parseNumericText(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const strict = String(raw)
    .replace(/PKR|Rs\.?|%|\s|,/gi, '')
    .trim();
  if (!strict || strict === '-' || strict === '--' || strict === 'N/A') return null;
  const num = Number(strict);
  return Number.isFinite(num) ? num : null;
}

export function normalizeMufapDateToIso(rawDate: string | undefined | null): string {
  const s = (rawDate ?? '').trim();
  if (!s) return new Date().toISOString().slice(0, 10);

  // YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyNum = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyNum) {
    return `${dmyNum[3]}-${dmyNum[2].padStart(2, '0')}-${dmyNum[1].padStart(2, '0')}`;
  }

  // "12 Dec 2026" or "12-Dec-2026"
  const dmyText = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{4})$/);
  if (dmyText) {
    const mon = MONTHS[dmyText[2].slice(0, 3).toLowerCase()];
    if (mon) {
      return `${dmyText[3]}-${mon}-${dmyText[1].padStart(2, '0')}`;
    }
  }

  // "Dec 12, 2026"
  const mdyText = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdyText) {
    const mon = MONTHS[mdyText[1].slice(0, 3).toLowerCase()];
    if (mon) {
      return `${mdyText[3]}-${mon}-${mdyText[2].padStart(2, '0')}`;
    }
  }

  return new Date().toISOString().slice(0, 10);
}

const PSX_SECTOR_CODE_FALLBACK: Record<string, string> = {
  '0801': 'Automobile Assembler',
  '0802': 'Automobile Parts & Accessories',
  '0803': 'Cable & Electrical Goods',
  '0804': 'Cement',
  '0805': 'Chemical',
  '0806': 'Close - End Mutual Fund',
  '0807': 'Commercial Banks',
  '0808': 'Engineering',
  '0809': 'Fertilizer',
  '0810': 'Food & Personal Care Products',
  '0811': 'Glass & Ceramics',
  '0812': 'Insurance',
  '0813': 'Inv. Banks / Inv. Cos. / Securities Cos.',
  '0814': 'Jute',
  '0815': 'Leasing Companies',
  '0816': 'Leather & Tanneries',
  '0818': 'Miscellaneous',
  '0819': 'Modarabas',
  '0820': 'Oil & Gas Exploration Companies',
  '0821': 'Oil & Gas Marketing Companies',
  '0822': 'Paper, Board & Packaging',
  '0823': 'Pharmaceuticals',
  '0824': 'Power Generation & Distribution',
  '0825': 'Refinery',
  '0826': 'Sugar & Allied Industries',
  '0827': 'Synthetic & Rayon',
  '0828': 'Technology & Communication',
  '0829': 'Textile Composite',
  '0830': 'Textile Spinning',
  '0831': 'Textile Weaving',
  '0832': 'Tobacco',
  '0833': 'Transport',
  '0834': 'Vanaspati & Allied Industries',
  '0835': 'Woollen',
  '0836': 'Real Estate Investment Trust',
  '0837': 'Exchange Traded Funds',
  '0838': 'Property',
};

function toTitleSector(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bCos\b/g, 'Cos.')
    .replace(/\bInv\b/g, 'Inv.');
}

export function mapPsxSectorToShariahCategory(
  sectorName: string,
  sectorCode = '',
  isShariah = true,
): string {
  const s = sectorName.toLowerCase();
  if (sectorCode === '0820' || sectorCode === '0821' || sectorCode === '0825' || s.includes('oil & gas') || s.includes('refinery')) {
    return 'Energy & Exploration';
  }
  if (sectorCode === '0807' || s.includes('commercial bank') || s.includes('islamic bank') || s.includes('modaraba')) {
    if (!isShariah && !s.includes('islamic') && !s.includes('modaraba')) {
      return 'Commercial Banks';
    }
    return 'Islamic Banking';
  }
  if (sectorCode === '0804' || sectorCode === '0811' || s.includes('cement') || s.includes('glass')) {
    return 'Cement & Materials';
  }
  if (sectorCode === '0809' || sectorCode === '0805' || s.includes('fertilizer') || s.includes('chemical')) {
    return 'Fertilizer & Chemicals';
  }
  if (sectorCode === '0828' || s.includes('technology') || s.includes('telecom')) {
    return 'Technology & Telecom';
  }
  if (sectorCode === '0824' || s.includes('power') || s.includes('utilities')) {
    return 'Power & Utilities';
  }
  if (sectorCode === '0823' || s.includes('pharma') || s.includes('health')) {
    return 'Pharma & Healthcare';
  }
  if (
    sectorCode === '0801' ||
    sectorCode === '0802' ||
    sectorCode === '0808' ||
    sectorCode === '0803' ||
    s.includes('automobile') ||
    s.includes('engineering') ||
    s.includes('cable')
  ) {
    return 'Automobile & Engineering';
  }
  return sectorName ? toTitleSector(sectorName) : 'Other PSX Equity';
}

export function parseDpsPsxScreenerHtml(html: string): ParsedPsxScreenerQuote[] {
  const $ = cheerio.load(html);

  const sectorCodeMap = new Map<string, string>(Object.entries(PSX_SECTOR_CODE_FALLBACK));
  $('select option').each((_, opt) => {
    const val = ($(opt).attr('value') ?? '').trim();
    const label = $(opt).text().trim();
    if (/^\d{4}$/.test(val) && label) {
      sectorCodeMap.set(val, toTitleSector(label));
    }
  });

  const results: ParsedPsxScreenerQuote[] = [];
  const seen = new Set<string>();

  $('table tbody tr').each((_, row) => {
    const cells = $(row).find('td');
    if (cells.length < 11) return;

    const rawSym = $(cells[0]).attr('data-order') || $(cells[0]).text();
    const symbol = rawSym.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!symbol || seen.has(symbol)) return;

    const sectorCode = $(cells[1]).text().trim();
    const listedIn = $(cells[2]).text().trim().toUpperCase();
    const marketCapRaw = parseNumericText($(cells[3]).attr('data-order') || $(cells[3]).text());
    const price = parseNumericText($(cells[4]).attr('data-order') || $(cells[4]).text());
    const changePct = parseNumericText($(cells[5]).attr('data-order') || $(cells[5]).text()) ?? 0;
    const oneYearRaw = parseNumericText($(cells[6]).attr('data-order') || $(cells[6]).text());
    const peRatio = parseNumericText($(cells[7]).attr('data-order') || $(cells[7]).text());
    const dividendYieldPct = parseNumericText($(cells[8]).attr('data-order') || $(cells[8]).text());
    const freeFloatRaw = parseNumericText($(cells[9]).attr('data-order') || $(cells[9]).text());
    const volume = parseNumericText($(cells[10]).attr('data-order') || $(cells[10]).text()) ?? 0;

    if (price === null || price <= 0) return;

    seen.add(symbol);
    const sectorName = sectorCodeMap.get(sectorCode) ?? 'PSX Equity';

    results.push({
      symbol,
      sectorCode,
      sectorName,
      listedIn,
      marketCapBln:
        marketCapRaw !== null && marketCapRaw > 0
          ? Number((marketCapRaw / 1_000_000_000).toFixed(2))
          : null,
      price: Number(price.toFixed(2)),
      changePct: Number(changePct.toFixed(2)),
      oneYearChangePct: oneYearRaw !== null ? Number(oneYearRaw.toFixed(2)) : null,
      peRatio: peRatio !== null && peRatio > 0 ? Number(peRatio.toFixed(2)) : null,
      dividendYieldPct:
        dividendYieldPct !== null && dividendYieldPct >= 0
          ? Number(dividendYieldPct.toFixed(2))
          : null,
      freeFloatMln:
        freeFloatRaw !== null && freeFloatRaw > 0
          ? Number((freeFloatRaw / 1_000_000).toFixed(2))
          : null,
      volume: Math.max(0, Math.round(volume)),
    });
  });

  return results;
}

export function parseDpsPsxCompanyHtml(symbol: string, html: string): ParsedPsxCompanyQuote | null {
  const $ = cheerio.load(html);
  const cleanSymbol = symbol.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleanSymbol) return null;

  const titleText = $('title').text().trim();
  const titleMatch = titleText.match(/Stock quote for\s+(.+?)\s*-\s*Pakistan Stock Exchange/i);
  const name =
    $('.quote__name').first().text().trim() ||
    (titleMatch ? titleMatch[1].trim() : cleanSymbol);

  const sectorName =
    $('.quote__sector span').first().text().trim() ||
    $('.quote__sector').first().text().trim() ||
    'PSX Equity';

  const priceBlock = $('.quote__price').first().text().replace(/\s+/g, ' ').trim();
  const priceMatch = priceBlock.match(/(?:Rs\.?|PKR)?\s*([\d,]+\.\d+|[\d,]+)/i);
  const price = priceMatch ? parseNumericText(priceMatch[1]) : null;
  if (price === null || price <= 0) return null;

  const changeBlock = $('.quote__change').first().text().replace(/\s+/g, ' ').trim();
  const chgMatches = changeBlock.match(/([+-]?[\d,]+\.\d+)\s*\(([+-]?[\d.]+)%\)/);
  const change = chgMatches ? parseNumericText(chgMatches[1]) ?? 0 : 0;
  const changePct = chgMatches ? parseNumericText(chgMatches[2]) ?? 0 : 0;

  let volume = 0;
  let high52w: number | null = null;
  let low52w: number | null = null;

  $('.stats_item').each((_, el) => {
    const label = $(el).find('.stats_label').text().trim().toLowerCase();
    const val = $(el).find('.stats_value').text().trim();
    const full = $(el).text().replace(/\s+/g, ' ').trim();
    if (label.includes('volume') || /^volume/i.test(full)) {
      const parsedVol = parseNumericText(val || full.replace(/volume/i, ''));
      if (parsedVol !== null && parsedVol >= 0) volume = Math.round(parsedVol);
    }
    if (label.includes('52-week') || /52-week range/i.test(full)) {
      const rangeNums = (val || full).match(/([\d,]+\.\d+)\s*[—–-]\s*([\d,]+\.\d+)/);
      if (rangeNums) {
        low52w = parseNumericText(rangeNums[1]);
        high52w = parseNumericText(rangeNums[2]);
      }
    }
  });

  return {
    symbol: cleanSymbol,
    name: name.slice(0, 140),
    sectorName,
    price: Number(price.toFixed(2)),
    change: Number(change.toFixed(2)),
    changePct: Number(changePct.toFixed(2)),
    high52w,
    low52w,
    volume,
  };
}

export function parseBehtariFundMeta(html: string): ParsedMufapNavEntry | null {
  const descMatch =
    html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
    html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const desc = descMatch?.[1] ?? '';
  if (!desc) return null;

  // e.g. "Mahaana Islamic Cash Fund NAV: Rs 112.4225 on 12 Dec 2026. 1-year return 10.59%."
  const navMatch = desc.match(/NAV:\s*(?:Rs\.?|PKR)?\s*([\d,]+\.\d+)\s+on\s+([0-9]{1,2}\s+[A-Za-z]+\s+[0-9]{4})/i);
  if (!navMatch) return null;

  const nav = parseNumericText(navMatch[1]);
  if (nav === null || nav <= 0) return null;

  const retMatch = desc.match(/1-year return\s*([+-]?\d+(?:\.\d+)?)%/i);
  const oneYearReturnPct = retMatch ? Number(retMatch[1]) : null;
  const fundName =
    desc.split(/\s+NAV:/i)[0]?.trim() ||
    titleMatch?.[1]?.split('NAV')[0]?.trim() ||
    'MUFAP Fund';

  return {
    fundName,
    nav: Number(nav.toFixed(4)),
    validityDate: normalizeMufapDateToIso(navMatch[2]),
    oneYearReturnPct: oneYearReturnPct !== null && Number.isFinite(oneYearReturnPct) ? oneYearReturnPct : null,
    sourceLabel: 'BEHTARI_MUFAP',
  };
}

export function parsePqamclPricesHtml(html: string): ParsedMufapNavEntry[] {
  const $ = cheerio.load(html);
  const latestByFund = new Map<string, ParsedMufapNavEntry>();

  $('table tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 6) return;

    const fundName = $(tds[0]).text().replace(/\s+/g, ' ').trim();
    if (!fundName || fundName.toLowerCase() === 'fund name') return;

    // Columns: Fund Name | Offer Price | Repurchase Price (NAV) | TER | Mgmt Fee | Selling Exp | Front Load | Date
    const repurchaseNav = parseNumericText($(tds[2]).text());
    const dateRaw = $(tds[tds.length - 1]).text().trim();
    if (repurchaseNav === null || repurchaseNav <= 0) return;

    const validityDate = normalizeMufapDateToIso(dateRaw);
    const key = fundName.toLowerCase();
    const existing = latestByFund.get(key);
    if (!existing || validityDate > existing.validityDate) {
      latestByFund.set(key, {
        fundName,
        nav: Number(repurchaseNav.toFixed(4)),
        validityDate,
        oneYearReturnPct: null,
        sourceLabel: 'PQAMCL_DIRECT',
      });
    }
  });

  return Array.from(latestByFund.values());
}

export function parseIslamicFundsNavHtml(html: string): ParsedMufapNavEntry[] {
  const $ = cheerio.load(html);
  const entries: ParsedMufapNavEntry[] = [];
  const seen = new Set<string>();

  $('table tbody tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 4) return;
    const fundName = $(tds[0]).text().replace(/\s+/g, ' ').trim();
    const category = $(tds[1]).text().replace(/\s+/g, ' ').trim();
    const nav = parseNumericText($(tds[2]).text());
    const dateRaw = $(tds[3]).text().trim();

    if (!fundName || nav === null || nav <= 0) return;
    const key = fundName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    entries.push({
      fundName,
      category,
      nav: Number(nav.toFixed(4)),
      validityDate: normalizeMufapDateToIso(dateRaw),
      oneYearReturnPct: null,
      sourceLabel: 'ISLAMICFUNDS_MUFAP',
    });
  });

  return entries;
}
