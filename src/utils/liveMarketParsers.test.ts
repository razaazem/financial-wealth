import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapPsxSectorToShariahCategory,
  normalizeMufapDateToIso,
  parseBehtariFundMeta,
  parseBehtariMutualFundsListingHtml,
  parseDpsPsxAnnouncementsHtml,
  parseDpsPsxCompanyHtml,
  parseDpsPsxScreenerHtml,
  parseIslamicFundsNavHtml,
  parsePqamclPricesHtml,
} from './liveMarketParsers.ts';

test('normalizeMufapDateToIso converts DD-MM-YYYY, DD Mon YYYY, and ISO dates', () => {
  assert.equal(normalizeMufapDateToIso('2026-12-12'), '2026-12-12');
  assert.equal(normalizeMufapDateToIso('11-12-2026'), '2026-12-11');
  assert.equal(normalizeMufapDateToIso('12 Dec 2026'), '2026-12-12');
  assert.equal(normalizeMufapDateToIso('Dec 8, 2026'), '2026-12-08');
});

test('parseDpsPsxScreenerHtml extracts all symbols, sector names, 1Y performance, and KMI status', () => {
  const html = `
    <select id="sector">
      <option value="0807">COMMERCIAL BANKS</option>
      <option value="0804">CEMENT</option>
    </select>
    <table>
      <tbody>
        <tr>
          <td data-order="HBL">HBL</td>
          <td>0807</td>
          <td>ALLSHR KSE100</td>
          <td data-order="245000000000">245.0B</td>
          <td data-order="167.25">167.25</td>
          <td data-order="1.45">1.45%</td>
          <td data-order="42.80">42.80%</td>
          <td data-order="4.12">4.12</td>
          <td data-order="9.56">9.56%</td>
          <td data-order="580000000">580M</td>
          <td data-order="3210000">3,210,000</td>
        </tr>
        <tr>
          <td data-order="LUCK">LUCK</td>
          <td>0804</td>
          <td>ALLSHR KMIALLSHR KSE100 KMI30</td>
          <td data-order="348000000000">348.0B</td>
          <td data-order="1188.50">1,188.50</td>
          <td data-order="-0.75">-0.75%</td>
          <td data-order="58.4">58.4%</td>
          <td data-order="6.8">6.80</td>
          <td data-order="1.4">1.40%</td>
          <td data-order="110000000">110M</td>
          <td data-order="840000">840,000</td>
        </tr>
      </tbody>
    </table>
  `;

  const quotes = parseDpsPsxScreenerHtml(html);
  assert.equal(quotes.length, 2);

  assert.equal(quotes[0].symbol, 'HBL');
  assert.equal(quotes[0].sectorName, 'Commercial Banks');
  assert.equal(quotes[0].price, 167.25);
  assert.equal(quotes[0].changePct, 1.45);
  assert.equal(quotes[0].oneYearChangePct, 42.8);
  assert.equal(quotes[0].peRatio, 4.12);
  assert.equal(quotes[0].dividendYieldPct, 9.56);
  assert.equal(quotes[0].marketCapBln, 245);
  assert.equal(quotes[0].volume, 3210000);

  assert.equal(quotes[1].symbol, 'LUCK');
  assert.equal(quotes[1].sectorName, 'Cement');
  assert.equal(quotes[1].oneYearChangePct, 58.4);
  assert.ok(quotes[1].listedIn.includes('KMI30'));
});

test('parseDpsPsxCompanyHtml extracts live full company name, price, change, and 52W range', () => {
  const html = `
    <html>
      <head><title>Stock quote for Habib Bank Limited - Pakistan Stock Exchange</title></head>
      <body>
        <div class="quote__name">Habib Bank Limited</div>
        <div class="quote__sector"><span>Commercial Banks</span></div>
        <div class="quote__price">Rs.168.40</div>
        <div class="quote__change">2.15 (1.29%)</div>
        <div class="stats_item">
          <div class="stats_label">Volume</div>
          <div class="stats_value">4,120,500</div>
        </div>
        <div class="stats_item">
          <div class="stats_label">52-Week Range</div>
          <div class="stats_value">104.50 — 184.00</div>
        </div>
      </body>
    </html>
  `;
  const quote = parseDpsPsxCompanyHtml('hbl', html);
  assert.ok(quote);
  assert.equal(quote.symbol, 'HBL');
  assert.equal(quote.name, 'Habib Bank Limited');
  assert.equal(quote.sectorName, 'Commercial Banks');
  assert.equal(quote.price, 168.4);
  assert.equal(quote.changePct, 1.29);
  assert.equal(quote.low52w, 104.5);
  assert.equal(quote.high52w, 184);
  assert.equal(quote.volume, 4120500);
});

test('parseBehtariFundMeta extracts exact MUFAP NAV, date, and 1-year return', () => {
  const html = `
    <html>
      <head>
        <meta name="description" content="Mahaana Islamic Cash Fund NAV: Rs 112.4225 on 12 Dec 2026. 1-year return 10.59%. Compare yields." />
      </head>
    </html>
  `;
  const entry = parseBehtariFundMeta(html);
  assert.ok(entry);
  assert.equal(entry.fundName, 'Mahaana Islamic Cash Fund');
  assert.equal(entry.nav, 112.4225);
  assert.equal(entry.validityDate, '2026-12-12');
  assert.equal(entry.oneYearReturnPct, 10.59);
});

test('parsePqamclPricesHtml picks newest repurchase NAV date per fund', () => {
  const html = `
    <table>
      <tbody>
        <tr>
          <td>Pak-Qatar Income Plan</td>
          <td>124.9000</td>
          <td>123.5100</td>
          <td>0.92%</td>
          <td>0.65%</td>
          <td>0.1%</td>
          <td>0%</td>
          <td>09-12-2026</td>
        </tr>
        <tr>
          <td>Pak-Qatar Income Plan</td>
          <td>124.9600</td>
          <td>123.5706</td>
          <td>0.92%</td>
          <td>0.65%</td>
          <td>0.1%</td>
          <td>0%</td>
          <td>11-12-2026</td>
        </tr>
      </tbody>
    </table>
  `;
  const rows = parsePqamclPricesHtml(html);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nav, 123.5706);
  assert.equal(rows[0].validityDate, '2026-12-11');
});

test('parseIslamicFundsNavHtml extracts all Shariah fund NAV rows cleanly', () => {
  const html = `
    <table>
      <tbody>
        <tr>
          <td>Alhamra Islamic Money Market Fund</td>
          <td>Shariah Compliant Money Market</td>
          <td>101.2456</td>
          <td>11-12-2026</td>
        </tr>
        <tr>
          <td>Al-Ameen Shariah Stock Fund</td>
          <td>Shariah Compliant Equity</td>
          <td>289.1100</td>
          <td>11-12-2026</td>
        </tr>
      </tbody>
    </table>
  `;
  const entries = parseIslamicFundsNavHtml(html);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].fundName, 'Alhamra Islamic Money Market Fund');
  assert.equal(entries[0].nav, 101.2456);
  assert.equal(entries[0].validityDate, '2026-12-11');
});

test('mapPsxSectorToShariahCategory maps PSX sector codes into clean Shariah buckets', () => {
  assert.equal(mapPsxSectorToShariahCategory('Commercial Banks', '0807', true), 'Islamic Banking');
  assert.equal(mapPsxSectorToShariahCategory('Commercial Banks', '0807', false), 'Commercial Banks');
  assert.equal(mapPsxSectorToShariahCategory('Cement', '0804'), 'Cement & Materials');
  assert.equal(mapPsxSectorToShariahCategory('Technology & Communication', '0828'), 'Technology & Telecom');
});

test('parseBehtariMutualFundsListingHtml parses __NEXT_DATA__ directory with returns, TER, AUM, and Shariah flag', () => {
  const payload = {
    props: {
      pageProps: {
        view: {
          page: 1,
          totalPages: 31,
          totalItems: 620,
          categories: [
            { id: '18', name: 'Shariah Compliant Money Market' },
            { id: '2', name: 'Equity' },
          ],
          amcs: [
            { id: 'amc-1', name: 'Al Meezan Investment Management Limited' },
            { id: 'amc-2', name: 'National Investment Trust Limited' },
          ],
          funds: [
            {
              name: 'Meezan Cash Fund',
              sy: 'MCF',
              nav: 53.9875,
              nav_dt: '2026-12-11',
              isShariah: true,
              type: 'Shariah-Compliant',
              riskProfile: 'Low',
              category: '18',
              amc_id: 'amc-1',
              aum: 174951950000,
              ter: 0.013,
              ret: { '365d': 0.1001, ytd: 0.1028 },
            },
            {
              name: 'National Investment Unit Trust',
              sy: 'NIUT',
              nav: 112.5,
              nav_dt: '2026-12-11',
              isShariah: false,
              type: 'Conventional',
              riskProfile: 'High',
              category: '2',
              amc_id: 'amc-2',
              aum: 86144560000,
              ter: 0.0299,
              ret: { '365d': -0.0729, ytd: -0.0497 },
            },
            {
              name: 'Zero NAV Fund Should Skip',
              sy: 'BAD',
              nav: 0,
              nav_dt: '2026-12-11',
              isShariah: true,
            },
          ],
        },
      },
    },
  };
  const html = `<html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
  const parsed = parseBehtariMutualFundsListingHtml(html);
  assert.ok(parsed);
  assert.equal(parsed.totalPages, 31);
  assert.equal(parsed.totalItems, 620);
  assert.equal(parsed.entries.length, 2);

  assert.equal(parsed.entries[0].fundName, 'Meezan Cash Fund');
  assert.equal(parsed.entries[0].symbolCode, 'MCF');
  assert.equal(parsed.entries[0].amcName, 'Al Meezan Investment Management Limited');
  assert.equal(parsed.entries[0].category, 'Shariah Compliant Money Market');
  assert.equal(parsed.entries[0].isShariah, true);
  assert.equal(parsed.entries[0].nav, 53.9875);
  assert.equal(parsed.entries[0].oneYearReturnPct, 10.01);
  assert.equal(parsed.entries[0].ytdReturnPct, 10.28);
  assert.equal(parsed.entries[0].expenseRatioPct, 1.3);
  assert.equal(parsed.entries[0].aumBln, 174.95);

  assert.equal(parsed.entries[1].isShariah, false);
  assert.equal(parsed.entries[1].category, 'Equity');
  assert.equal(parsed.entries[1].oneYearReturnPct, -7.29);
  assert.equal(parsed.entries[1].ytdReturnPct, -4.97);
});

test('parseDpsPsxAnnouncementsHtml extracts AGM, EOGM, and book closure notices', () => {
  const html = `
    <table>
      <tbody>
        <tr>
          <td>2026-12-12</td>
          <td>MEBL</td>
          <td>Meezan Bank Limited</td>
          <td><a href="/company/MEBL">Notice of Annual General Meeting (AGM) &amp; Book Closure</a></td>
        </tr>
        <tr>
          <td>Dec 10, 2026</td>
          <td>OGDC</td>
          <td>Oil &amp; Gas Development Co</td>
          <td>Board Meeting for Quarterly Financial Results</td>
        </tr>
      </tbody>
    </table>
  `;
  const parsed = parseDpsPsxAnnouncementsHtml(html);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].symbol, 'MEBL');
  assert.equal(parsed[0].category, 'AGM');
  assert.equal(parsed[0].date, '2026-12-12');
  assert.equal(parsed[0].url, 'https://dps.psx.com.pk/company/MEBL');
  assert.equal(parsed[1].symbol, 'OGDC');
  assert.equal(parsed[1].category, 'FINANCIAL_RESULTS');
});


