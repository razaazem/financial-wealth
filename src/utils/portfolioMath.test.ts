import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PSX_INDICES,
  KMI30_MAP,
  KMI30_UNIVERSE,
  MUFAP_REFERENCE_FUNDS,
  DEMO_HOLDINGS,
  DEMO_FUNDS,
  DEMO_DIVIDENDS,
  DEMO_ALERTS,
} from '../data/kmi30Universe';
import {
  calculateDividendTax,
  calculatePortfolioSummary,
  canAddNewStock,
  computeAggregateFundsReturnMetrics,
  computeCapitalDeploymentPlan,
  computeConsolidatedPortfolioTotals,
  computeDashboardSunburstData,
  computeDayPnlForHoldings,
  computeFireProjection,
  computeFullNetWorthSummary,
  computeFundReturnMetrics,
  computeFundTaxYearProjections,
  computeMonthlyDividendSeries,
  computeMutualFundLookThrough,
  computePortfolioShariahAnalysis,
  computeRebalancePlan,
  computeRetirementProjection,
  computeSalaryExpenseBudget,
  computeSalaryInvestmentPlan,
  computeShariahCategoryBreakdown,
  computeTargetWeights,
  detectPendingDividendsForHoldings,
  evaluateAlerts,
  executeStockTrade,
  filterPortfolioRecords,
  generatePortfolioPerformanceSeries,
  getShariahTop40Stocks,
  isKmi30RulesPassed,
  isShariahCompliantStock,
  isShariahTop40Symbol,
  isTakafulOrFlexiPlanName,
  matchMufapReferenceForAccount,
  parseInvestifyCsv,
  reconcileFundImports,
  revalueFundsWithMufapNavs,
  suggestDiversificationAdditions,
  summarizeAllPortfolios,
} from './portfolioMath';

test('canAddNewStock allows adding unlimited distinct stocks beyond 12', () => {
  assert.equal(DEMO_HOLDINGS.length, 10);

  const existingCheck = canAddNewStock(DEMO_HOLDINGS, 'MEBL');
  assert.equal(existingCheck.allowed, true);

  // Adding 13th and 14th stocks is allowed without cap restriction
  const with12 = [
    ...DEMO_HOLDINGS,
    { ...DEMO_HOLDINGS[0], id: 'h11', symbol: 'POL' },
    { ...DEMO_HOLDINGS[0], id: 'h12', symbol: 'PSO' },
  ];
  const unlimitedCheck = canAddNewStock(with12, 'MTL', 12);
  assert.equal(unlimitedCheck.allowed, true);
  assert.match(unlimitedCheck.reason, /13 distinct stocks/);
});

test('calculateDividendTax applies 15% Filer vs 30% Non-Filer WHT', () => {
  const filer = calculateDividendTax(10, 500, 'FILER');
  assert.equal(filer.grossAmount, 5000);
  assert.equal(filer.whtRate, 0.15);
  assert.equal(filer.netAmount, 4250);

  const nonFiler = calculateDividendTax(10, 500, 'NON_FILER');
  assert.equal(nonFiler.grossAmount, 5000);
  assert.equal(nonFiler.whtRate, 0.3);
  assert.equal(nonFiler.netAmount, 3500);
});

test('calculatePortfolioSummary aggregates PSX equities, PQFT, Mahaana, and optimal 10-12 status', () => {
  const summary = calculatePortfolioSummary(
    DEMO_HOLDINGS,
    DEMO_FUNDS,
    DEMO_DIVIDENDS,
    KMI30_MAP,
    'FILER',
    10,
    12,
  );

  assert.equal(summary.distinctStockCount, 10);
  assert.equal(summary.stockCapStatus, 'OPTIMAL_10_12');
  assert.equal(summary.fundsTotalValue, 1020000);
  assert.ok(summary.psxMarketValue > 1500000);
  assert.equal(
    Number((summary.psxMarketValue + summary.fundsTotalValue).toFixed(2)),
    summary.totalNetWorth,
  );
  assert.ok(summary.shariahPurificationDue > 0);
});

test('computeShariahCategoryBreakdown sums weights to ~100%', () => {
  const slices = computeShariahCategoryBreakdown(DEMO_HOLDINGS, KMI30_MAP);
  assert.ok(slices.length >= 5);
  const weightSum = slices.reduce((acc, s) => acc + s.weightPct, 0);
  assert.ok(Math.abs(weightSum - 100) < 0.1);
});

test('evaluateAlerts triggers MEBL price above and HUBC yield above', () => {
  const evaluated = evaluateAlerts(DEMO_ALERTS, DEMO_HOLDINGS, KMI30_MAP);
  const meblAlert = evaluated.find((e) => e.alert.id === 'alt_mebl_target');
  const ogdcAlert = evaluated.find((e) => e.alert.id === 'alt_ogdc_dip');
  const hubcAlert = evaluated.find((e) => e.alert.id === 'alt_hubc_yield');

  assert.equal(meblAlert?.triggered, true);
  assert.equal(ogdcAlert?.triggered, false);
  assert.equal(hubcAlert?.triggered, true);
});

test('parseInvestifyCsv parses Investify.pk tabular exports', () => {
  const csv = `Symbol,Qty,Avg Cost,Current Price
MEBL, 500, 205.50, 242.80
OGDC, 1000, "155.00"
`;
  const parsed = parseInvestifyCsv(csv, KMI30_MAP);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].symbol, 'MEBL');
  assert.equal(parsed[0].shares, 500);
  assert.equal(parsed[0].avgCost, 205.5);
  assert.equal(parsed[1].symbol, 'OGDC');
  assert.equal(parsed[1].currentPrice, KMI30_MAP.OGDC.price);
});

test('computePortfolioShariahAnalysis categorizes selected 10-12 stocks and computes weighted KMI-30 ratios', () => {
  const analysis = computePortfolioShariahAnalysis(DEMO_HOLDINGS, KMI30_MAP);

  assert.equal(analysis.kmiVerifiedCount, 10);
  assert.equal(analysis.nonKmiCount, 0);
  assert.equal(analysis.allFourRulesPassCount, 10);
  assert.ok(analysis.sectorClusters.length >= 6);
  const clusterWeightSum = analysis.sectorClusters.reduce((s, c) => s + c.weightPct, 0);
  assert.ok(Math.abs(clusterWeightSum - 100) < 0.2);

  // Shariah thresholds must stay within Meezan KMI-30 bounds
  assert.ok(analysis.weightedDebtToAssetsPct < 37);
  assert.ok(analysis.weightedNonCompliantInvPct < 33);
  assert.ok(analysis.weightedNonCompliantIncomePct < 5);
  assert.ok(analysis.weightedIlliquidAssetsPct >= 25);
  assert.ok(analysis.weightedPe > 3 && analysis.weightedPe < 15);
  assert.ok(analysis.weightedRoePct > 20);
  assert.ok(analysis.totalAnnualPurificationPkr > 0);

  assert.equal(isKmi30RulesPassed(KMI30_MAP.MEBL.shariahScreening), true);
  assert.equal(
    isKmi30RulesPassed({
      ...KMI30_MAP.MEBL.shariahScreening,
      debtToAssetsPct: 41.2,
    }),
    false,
  );
});

test('reconcileFundImports updates matching PQFT/Mahaana funds from MUFAP NAV updates and adds new funds', () => {
  const result = reconcileFundImports(
    DEMO_FUNDS,
    [
      {
        provider: 'PQFT',
        fundName: 'Pak-Qatar Islamic Income Fund',
        accountType: 'MUTUAL_FUND',
        riskProfile: 'LOW_RISK_SHARIAH',
        units: 5000,
        nav: 108.0,
        investedAmount: 480000,
        currentValue: 540000,
      },
      {
        provider: 'OTHER',
        fundName: 'Meezan Cash Fund',
        accountType: 'MUTUAL_FUND',
        riskProfile: 'LOW_RISK_SHARIAH',
        units: 1000,
        nav: 52.5,
        investedAmount: 50000,
        currentValue: 52500,
      },
    ],
    [
      {
        provider: 'MAHAANA',
        fundName: 'Mahaana Islamic Equity VPS',
        nav: 155.0,
      },
    ],
  );

  assert.equal(result.updatedFunds.length, 2);
  const pqftUpdated = result.updatedFunds.find((f) => f.id === 'demo_pqft_lowrisk');
  assert.equal(pqftUpdated?.units, 5000);
  assert.equal(pqftUpdated?.currentValue, 540000);

  const mahaanaUpdated = result.updatedFunds.find((f) => f.id === 'demo_mahaana_vps_eq');
  assert.equal(mahaanaUpdated?.nav, 155.0);
  assert.equal(mahaanaUpdated?.currentValue, Number((DEMO_FUNDS[2].units * 155.0).toFixed(2)));

  assert.equal(result.newFundDrafts.length, 1);
  assert.equal(result.newFundDrafts[0].fundName, 'Meezan Cash Fund');
});

test('computeTargetWeights normalizes PSX index, equal, sector-balanced, and custom weights to ~100%', () => {
  for (const strategy of [
    'PSX_INDEX_WEIGHT',
    'SECTOR_BALANCED',
    'EQUAL_WEIGHT',
    'DIVIDEND_TILT',
  ] as const) {
    const weights = computeTargetWeights(DEMO_HOLDINGS, KMI30_MAP, strategy);
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 100) < 0.25, `${strategy} summed to ${total}`);
  }

  // PSX index weightage gives MEBL higher target weight than GLAXO
  const psxWeights = computeTargetWeights(DEMO_HOLDINGS, KMI30_MAP, 'PSX_INDEX_WEIGHT');
  assert.ok(psxWeights.MEBL > psxWeights.GLAXO);
});

test('computeRebalancePlan computes full buy/trim trades and buy-only cash injection cleanly', () => {
  const fullPlan = computeRebalancePlan({
    holdings: DEMO_HOLDINGS,
    universeMap: KMI30_MAP,
    strategy: 'PSX_INDEX_WEIGHT',
    additionalCashPkr: 0,
    buyOnly: false,
  });
  assert.equal(fullPlan.rows.length, 10);
  assert.ok(fullPlan.totalBuyPkr > 0 || fullPlan.totalTrimPkr > 0);

  const buyOnlyPlan = computeRebalancePlan({
    holdings: DEMO_HOLDINGS,
    universeMap: KMI30_MAP,
    strategy: 'PSX_INDEX_WEIGHT',
    additionalCashPkr: 200000,
    buyOnly: true,
  });
  assert.equal(buyOnlyPlan.totalTrimPkr, 0);
  assert.ok(buyOnlyPlan.totalBuyPkr > 180000 && buyOnlyPlan.totalBuyPkr <= 200000);
  assert.ok(buyOnlyPlan.rows.every((r) => r.deltaShares >= 0));
});

test('suggestDiversificationAdditions finds missing sectors and continues past 12 holdings', () => {
  const with12 = [
    ...DEMO_HOLDINGS,
    { ...DEMO_HOLDINGS[0], id: 'h11', symbol: 'POL' },
    { ...DEMO_HOLDINGS[0], id: 'h12', symbol: 'PSO' },
  ];
  const { remainingSlots, suggestions } = suggestDiversificationAdditions(
    with12,
    KMI30_UNIVERSE,
  );
  assert.ok(remainingSlots > 10);
  assert.ok(suggestions.length >= 6);
  // Automobile & Engineering is missing in DEMO_HOLDINGS so MTL/INDU/ILP should rank high
  assert.ok(suggestions.some((s) => s.stock.shariahCategory === 'Automobile & Engineering'));
});

test('performance, monthly dividend, and mutual fund look-through helpers return valid analytics', () => {
  const perf = generatePortfolioPerformanceSeries(DEMO_HOLDINGS, DEMO_FUNDS, KMI30_MAP, 251583.33, '6M');
  assert.equal(perf.length, 12);
  assert.ok(perf[perf.length - 1].portfolioValue > 2000000);

  const monthlyDivs = computeMonthlyDividendSeries(DEMO_DIVIDENDS);
  assert.ok(monthlyDivs.length >= 2);
  assert.ok(monthlyDivs.some((m) => m.receivedNet > 0));
  assert.ok(monthlyDivs.some((m) => m.upcomingNet > 0));

  const lookThrough = computeMutualFundLookThrough(
    DEMO_FUNDS,
    MUFAP_REFERENCE_FUNDS,
    DEMO_HOLDINGS,
    KMI30_MAP,
  );
  const mixSum = lookThrough.combinedAssetMix.reduce((s, a) => s + a.pct, 0);
  assert.ok(Math.abs(mixSum - 100) < 0.5);
  assert.ok(lookThrough.lookThroughStocks.some((x) => x.symbol === 'MEBL' && x.fundIndirectValue > 0));
  assert.ok(KMI30_UNIVERSE.filter((s) => s.indexMembership === 'KSE_100_SHARIAH').length >= 15);
});

test('executeStockTrade handles BUY new, BUY merge, partial SELL realized P&L, full SELL delete, and portfolio isolation', () => {
  let seq = 0;
  const genId = (prefix: string) => `${prefix}_${++seq}`;

  // 1. Buy new position into portfolio 'pf_alpha'
  const buy1 = executeStockTrade({
    holdings: DEMO_HOLDINGS,
    portfolioId: 'pf_alpha',
    ownerId: 'demo',
    symbol: 'MEBL',
    side: 'BUY',
    shares: 500,
    price: 240,
    name: 'Meezan Bank Limited',
    sector: 'Commercial Banks',
    shariahCategory: 'Islamic Banking',
    isKmi30: true,
    generateId: genId,
  });
  assert.equal(buy1.ok, true);
  if (!buy1.ok) return;
  assert.equal(buy1.action, 'CREATED');
  assert.equal(buy1.transaction.realizedPnl, 0);
  assert.equal(buy1.transaction.totalAmount, 120000);
  // Original 'default' portfolio holdings remain untouched
  assert.equal(filterPortfolioRecords(buy1.nextHoldings, 'default').length, 10);
  assert.equal(filterPortfolioRecords(buy1.nextHoldings, 'pf_alpha').length, 1);

  // 2. Buy additional shares into 'pf_alpha' -> weighted avg cost = (500*240 + 500*260)/1000 = 250
  const buy2 = executeStockTrade({
    holdings: buy1.nextHoldings,
    portfolioId: 'pf_alpha',
    ownerId: 'demo',
    symbol: 'MEBL',
    side: 'BUY',
    shares: 500,
    price: 260,
    generateId: genId,
  });
  assert.equal(buy2.ok, true);
  if (!buy2.ok) return;
  assert.equal(buy2.action, 'UPDATED');
  assert.equal(buy2.holdingAffected?.shares, 1000);
  assert.equal(buy2.holdingAffected?.avgCost, 250);

  // 3. Partial sell 400 @ 275 -> realized P&L = (275 - 250) * 400 = +10000, remaining 600 @ 250
  const sell1 = executeStockTrade({
    holdings: buy2.nextHoldings,
    portfolioId: 'pf_alpha',
    ownerId: 'demo',
    symbol: 'MEBL',
    side: 'SELL',
    shares: 400,
    price: 275,
    generateId: genId,
  });
  assert.equal(sell1.ok, true);
  if (!sell1.ok) return;
  assert.equal(sell1.action, 'UPDATED');
  assert.equal(sell1.holdingAffected?.shares, 600);
  assert.equal(sell1.holdingAffected?.avgCost, 250);
  assert.equal(sell1.transaction.realizedPnl, 10000);

  // 4. Over-sell rejected cleanly
  const overSell = executeStockTrade({
    holdings: sell1.nextHoldings,
    portfolioId: 'pf_alpha',
    ownerId: 'demo',
    symbol: 'MEBL',
    side: 'SELL',
    shares: 700,
    price: 275,
    generateId: genId,
  });
  assert.equal(overSell.ok, false);

  // 5. Full sell remaining 600 @ 245 -> deletes holding in 'pf_alpha', realized P&L = -3000
  const sellAll = executeStockTrade({
    holdings: sell1.nextHoldings,
    portfolioId: 'pf_alpha',
    ownerId: 'demo',
    symbol: 'MEBL',
    side: 'SELL',
    shares: 600,
    price: 245,
    generateId: genId,
  });
  assert.equal(sellAll.ok, true);
  if (!sellAll.ok) return;
  assert.equal(sellAll.action, 'DELETED');
  assert.equal(sellAll.transaction.realizedPnl, -3000);
  assert.equal(filterPortfolioRecords(sellAll.nextHoldings, 'pf_alpha').length, 0);
  assert.equal(filterPortfolioRecords(sellAll.nextHoldings, 'default').length, 10);

  // 6. summarizeAllPortfolios reports separate totals per portfolio
  const metrics = summarizeAllPortfolios(
    [
      { id: 'default', ownerId: 'demo', name: 'Main', description: '', createdAt: '2026-01-01' },
      { id: 'pf_alpha', ownerId: 'demo', name: 'Alpha', description: '', createdAt: '2026-01-01' },
    ],
    sell1.nextHoldings,
    DEMO_FUNDS,
    KMI30_MAP,
  );
  assert.equal(metrics.length, 2);
  assert.equal(metrics[0].stockCount, 10);
  assert.equal(metrics[1].stockCount, 1);
  assert.ok(metrics[1].psxValue > 100000);
});

test('revalueFundsWithMufapNavs automatically updates PQFT, Mahaana VPS, and Pension fund NAV & values', () => {
  const customFunds = [
    ...DEMO_FUNDS,
    {
      id: 'demo_mtpf_eq',
      ownerId: 'demo',
      provider: 'OTHER' as const,
      fundName: 'Meezan Tahaffuz Pension Fund (VPS - Equity Sub-Fund)',
      accountType: 'RETIREMENT_VPS' as const,
      riskProfile: 'EQUITY_SHARIAH' as const,
      units: 100,
      nav: 1100.0,
      investedAmount: 100000,
      currentValue: 110000,
      lastUpdatedSource: 'MANUAL' as const,
    },
  ];
  const updatedMufap = MUFAP_REFERENCE_FUNDS.map((f) => {
    if (f.fundCode === 'PQIIF') return { ...f, nav: 112.5 };
    if (f.fundCode === 'MAHAANA_VPS_MM') return { ...f, nav: 124.0 };
    if (f.fundCode === 'MTPF_EQ') return { ...f, nav: 1250.0 };
    return f;
  });

  const res = revalueFundsWithMufapNavs(customFunds, updatedMufap);
  assert.equal(res.updatedFunds.length, 3);

  const pqft = res.nextFunds.find((f) => f.id === 'demo_pqft_lowrisk');
  assert.equal(pqft?.nav, 112.5);
  assert.equal(pqft?.currentValue, Number((pqft!.units * 112.5).toFixed(2)));
  assert.equal(pqft?.lastUpdatedSource, 'MUFAP_SYNC');

  const mtpf = res.nextFunds.find((f) => f.id === 'demo_mtpf_eq');
  assert.equal(mtpf?.nav, 1250.0);
  assert.equal(mtpf?.currentValue, 125000);
  assert.equal(mtpf?.lastUpdatedSource, 'MUFAP_SYNC');
});

test('detectPendingDividendsForHoldings creates PENDING_CONFIRMATION payouts excluded from totals until confirmed', () => {
  let seq = 0;
  const detected = detectPendingDividendsForHoldings({
    holdings: DEMO_HOLDINGS,
    dividends: DEMO_DIVIDENDS,
    announcements: [
      {
        symbol: 'MEBL',
        dps: 7.5,
        exDate: '2026-12-22',
        payoutDate: '2027-01-05',
        title: 'MEBL Interim Cash Dividend',
        source: 'LIVE_DPS_PSX',
      },
      {
        symbol: 'OGDC',
        dps: 3.25,
        exDate: '2026-12-18', // already in DEMO_DIVIDENDS
        payoutDate: '2026-12-30',
        title: 'OGDC Existing Dividend',
        source: 'PSX_SCHEDULE',
      },
      {
        symbol: 'EFERT',
        dps: 6.0,
        exDate: '2026-12-24',
        payoutDate: '2027-01-08',
        title: 'EFERT Dismissed Dividend',
        source: 'PSX_SCHEDULE',
      },
    ],
    taxFilerStatus: 'FILER',
    ownerId: 'demo',
    portfolioId: 'default',
    dismissedKeys: new Set(['default:EFERT:2026-12-24']),
    generateId: (p) => `${p}_${++seq}`,
  });

  // Only MEBL should be staged (OGDC exists, EFERT dismissed)
  assert.equal(detected.length, 1);
  assert.equal(detected[0].symbol, 'MEBL');
  assert.equal(detected[0].status, 'PENDING_CONFIRMATION');
  assert.equal(detected[0].grossAmount, 850 * 7.5);
  assert.equal(detected[0].netAmount, Number((850 * 7.5 * 0.85).toFixed(2)));

  // Summary and monthly bar chart must ignore PENDING_CONFIRMATION until user confirms
  const baseSummary = calculatePortfolioSummary(
    DEMO_HOLDINGS,
    DEMO_FUNDS,
    DEMO_DIVIDENDS,
    KMI30_MAP,
    'FILER',
  );
  const pendingSummary = calculatePortfolioSummary(
    DEMO_HOLDINGS,
    DEMO_FUNDS,
    [...DEMO_DIVIDENDS, ...detected],
    KMI30_MAP,
    'FILER',
  );
  assert.equal(pendingSummary.upcomingDividendsNet, baseSummary.upcomingDividendsNet);
  assert.equal(pendingSummary.receivedDividendsNet, baseSummary.receivedDividendsNet);
  assert.equal(
    computeMonthlyDividendSeries([...DEMO_DIVIDENDS, ...detected]).length,
    computeMonthlyDividendSeries(DEMO_DIVIDENDS).length,
  );
});

test('generatePortfolioPerformanceSeries populates multi-index comparison benchmarks across all 5 PSX indices', () => {
  const perf = generatePortfolioPerformanceSeries(
    DEMO_HOLDINGS,
    DEMO_FUNDS,
    KMI30_MAP,
    251583.33,
    '6M',
    DEFAULT_PSX_INDICES,
  );
  assert.equal(perf.length, 12);
  const last = perf[perf.length - 1];
  for (const code of ['KMI30', 'KSE100', 'KMIALLSHR', 'MZNPETF', 'ALLSHR', 'PSXDIV20'] as const) {
    assert.ok(last.indexValues && Number.isFinite(last.indexValues[code]));
    assert.ok(last.indexReturnsPct && Number.isFinite(last.indexReturnsPct[code]));
  }
  assert.ok(last.indexReturnsPct!.PSXDIV20 > last.indexReturnsPct!.ALLSHR);
});

test('computeCapitalDeploymentPlan splits PKR 200,000 across Emergency Fund, Cash Reserve, and exact PSX shares', () => {
  const smartPlan = computeCapitalDeploymentPlan({
    holdings: DEMO_HOLDINGS,
    funds: DEMO_FUNDS,
    universeMap: KMI30_MAP,
    portfolioFreeCash: 120000,
    newMoneyPkr: 200000,
    strategy: 'PSX_INDEX_WEIGHT',
    buyOnly: true,
    allocationMode: 'SMART_ANALYSIS',
  });

  // Emergency Fund gap exists (~680k target vs 500k PQFT) and Cash Cushion gap exists (~207k vs 120k)
  assert.ok(smartPlan.emergencyFundAddPkr > 0, 'Should recommend Emergency Fund top-up');
  assert.ok(smartPlan.totalCashReserveAddPkr > 0, 'Should recommend Cash Reserve top-up');
  assert.ok(smartPlan.actualEquityInvestedPkr > 100000, 'Should allocate majority to underweight PSX stocks');

  // Exact PKR conservation down to the rupee
  const conserved = Number(
    (
      smartPlan.emergencyFundAddPkr +
      smartPlan.totalCashReserveAddPkr +
      smartPlan.actualEquityInvestedPkr
    ).toFixed(2),
  );
  assert.equal(conserved, 200000);

  // Every rebalance row has accurate idealTargetValue & currentValue + deltaPkr === targetValue
  for (const row of smartPlan.rebalancePlan.rows) {
    assert.ok(row.idealTargetValue > 0);
    assert.equal(Number((row.currentValue + row.deltaPkr).toFixed(2)), row.targetValue);
  }

  // Equity-only mode deploys nearly all 200,000 via greedy residual sweep
  const equityOnly = computeCapitalDeploymentPlan({
    holdings: DEMO_HOLDINGS,
    funds: DEMO_FUNDS,
    universeMap: KMI30_MAP,
    portfolioFreeCash: 120000,
    newMoneyPkr: 200000,
    strategy: 'PSX_INDEX_WEIGHT',
    buyOnly: true,
    allocationMode: 'EQUITY_ONLY',
  });
  assert.equal(equityOnly.emergencyFundAddPkr, 0);
  assert.ok(equityOnly.actualEquityInvestedPkr >= 198000);
  assert.equal(
    Number((equityOnly.actualEquityInvestedPkr + equityOnly.totalCashReserveAddPkr).toFixed(2)),
    200000,
  );
});

test('computeConsolidatedPortfolioTotals aggregates Long-Term, Trading/Swing, and Full Free Cash', () => {
  const metrics = summarizeAllPortfolios(
    [
      {
        id: 'default',
        ownerId: 'demo',
        name: 'Core Long-Term',
        description: '',
        strategyType: 'LONG_TERM',
        freeCash: 120000,
        createdAt: '2026-01-01',
      },
      {
        id: 'swing_1',
        ownerId: 'demo',
        name: 'Swing Account',
        description: '',
        strategyType: 'TRADING_SWING',
        freeCash: 85000,
        createdAt: '2026-01-02',
      },
    ],
    DEMO_HOLDINGS,
    DEMO_FUNDS,
    KMI30_MAP,
  );

  const consolidated = computeConsolidatedPortfolioTotals(metrics);
  assert.equal(consolidated.totalFreeCashAllPortfolios, 205000);
  assert.equal(consolidated.byStrategy.LONG_TERM.count, 1);
  assert.equal(consolidated.byStrategy.LONG_TERM.freeCash, 120000);
  assert.equal(consolidated.byStrategy.TRADING_SWING.count, 1);
  assert.equal(consolidated.byStrategy.TRADING_SWING.freeCash, 85000);
  assert.equal(
    Number((consolidated.totalInvestedAssets + consolidated.totalFreeCashAllPortfolios).toFixed(2)),
    consolidated.totalWealthAllPortfolios,
  );
});

test('Core-Satellite, Risk Parity, and Barbell target weights sum to 100% with distinct tilts', () => {
  for (const strategy of ['CORE_SATELLITE', 'RISK_PARITY', 'BARBELL'] as const) {
    const weights = computeTargetWeights(DEMO_HOLDINGS, KMI30_MAP, strategy);
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 100) < 0.25, `${strategy} sum=${total}`);
    for (const h of DEMO_HOLDINGS) {
      assert.ok(weights[h.symbol] > 0, `${strategy} ${h.symbol} positive`);
    }
  }
});

test('computeFundTaxYearProjections computes days held and June/July Pakistan tax-return milestones', () => {
  const sampleFund = {
    ...DEMO_FUNDS[0],
    purchaseDate: '2026-01-15',
  };
  const proj = computeFundTaxYearProjections(sampleFund, MUFAP_REFERENCE_FUNDS, 18, '2026-12-13', 5);
  assert.equal(proj.purchaseDate, '2026-01-15');
  assert.ok(proj.daysHeld >= 330);
  assert.equal(proj.annualReturnRatePct, 18);
  assert.equal(proj.milestones.length, 5);
  assert.equal(proj.milestones[0].juneDate, '2027-06-30');
  assert.equal(proj.milestones[0].julyReturnDate, '2027-07-01');
  assert.ok(proj.milestones[0].projectedValue > sampleFund.currentValue);
  assert.ok(proj.milestones[4].projectedValue > proj.milestones[0].projectedValue);
});

test('computeDayPnlForHoldings & computeDashboardSunburstData aggregate Day P&L and hierarchical sectors', () => {
  const pnl = computeDayPnlForHoldings(DEMO_HOLDINGS, KMI30_MAP);
  assert.ok(pnl.marketValue > 0);
  assert.ok(pnl.costBasis > 0);
  assert.equal(Number((pnl.marketValue - pnl.costBasis).toFixed(2)), pnl.totalPnl);

  const sunburst = computeDashboardSunburstData(DEMO_HOLDINGS, KMI30_MAP);
  assert.ok(sunburst.length >= 5);
  const sectorWeightSum = sunburst.reduce((s, sec) => s + sec.weightPct, 0);
  assert.ok(Math.abs(sectorWeightSum - 100) < 0.2);
});

test('computeFullNetWorthSummary consolidates assets, emergency funds, retirement, loans given & borrowed', () => {
  const net = computeFullNetWorthSummary({
    allHoldings: DEMO_HOLDINGS,
    allFunds: DEMO_FUNDS,
    allPortfolios: [
      {
        id: 'default',
        ownerId: 'demo',
        name: 'Main',
        description: '',
        freeCash: 100000,
        createdAt: '2026-01-01',
      },
    ],
    universeMap: KMI30_MAP,
    loans: [
      {
        id: 'l1',
        ownerId: 'demo',
        direction: 'GIVEN',
        counterparty: 'Ali',
        principalAmount: 200000,
        remainingAmount: 150000,
        loanDate: '2026-06-01',
        dueDate: '2027-06-01',
        profitRatePct: 0,
        status: 'ACTIVE',
        note: 'Friend',
      },
      {
        id: 'l2',
        ownerId: 'demo',
        direction: 'BORROWED',
        counterparty: 'Brother',
        principalAmount: 50000,
        remainingAmount: 50000,
        loanDate: '2026-07-01',
        dueDate: '2027-01-01',
        profitRatePct: 0,
        status: 'ACTIVE',
        note: 'Short term',
      },
    ],
    wealthSettings: {
      id: 'default',
      ownerId: 'demo',
      emergencyFundManual: 80000,
      emergencyTargetMonths: 6,
      retirementFundManual: 120000,
      monthlySalary: 350000,
      monthlyExpenses: 175000,
      extraMonthlyInvestment: 75000,
      currentAge: 32,
      retirementAge: 58,
      expectedAnnualReturnPct: 18,
      inflationPct: 9,
      safeWithdrawalPct: 4,
    },
  });

  assert.equal(net.loansGivenActive, 150000);
  assert.equal(net.loansBorrowedActive, 50000);
  assert.equal(net.freeCashAllPortfolios, 100000);
  assert.equal(Number((net.grossAssets - net.totalLiabilities).toFixed(2)), net.netWorth);
});

test('FIRE, Retirement, Salary Investment, and Expense Budget calculators produce consistent math', () => {
  const fire = computeFireProjection({
    currentCorpus: 2500000,
    monthlyExpenses: 150000,
    monthlyContribution: 100000,
    annualReturnPct: 18,
    inflationPct: 9,
    safeWithdrawalPct: 4,
    currentAge: 32,
  });
  assert.equal(fire.fireNumber, 45000000);
  assert.ok(fire.yearsToFire !== null && fire.yearsToFire > 0 && fire.yearsToFire <= 25);

  const ret = computeRetirementProjection({
    currentRetirementBalance: 600000,
    monthlyContribution: 50000,
    currentAge: 32,
    retirementAge: 58,
    annualReturnPct: 17,
    inflationPct: 9,
    safeWithdrawalPct: 4,
  });
  assert.equal(ret.yearsToRetirement, 26);
  assert.ok(ret.projectedNominalCorpus > ret.projectedInflationAdjustedCorpus);
  assert.ok(ret.estimatedMonthlyPension > 0);

  const salPlan = computeSalaryInvestmentPlan({
    monthlySalary: 300000,
    essentialsPct: 50,
    emergencyPct: 10,
    psxEquitiesPct: 20,
    retirementVpsPct: 12,
    sadaqahOrGoalsPct: 8,
    expectedAnnualReturnPct: 18,
  });
  assert.equal(salPlan.essentialsAmount, 150000);
  assert.equal(salPlan.psxEquitiesContribution, 60000);
  assert.equal(salPlan.totalMonthlyInvested, 126000);
  assert.ok(salPlan.projected10YrCorpus > salPlan.projected5YrCorpus);

  const budget = computeSalaryExpenseBudget({
    monthlySalary: 300000,
    actualMonthlyExpenses: 170000,
    currentEmergencyReserve: 680000,
    targetEmergencyMonths: 6,
  });
  assert.equal(budget.actualMonthlySurplus, 130000);
  assert.equal(budget.emergencyCoverageMonths, 4.0);
  assert.equal(budget.status, 'SURPLUS_HEALTHY');
});

test('suggestDiversificationAdditions strictly excludes conventional banks and PSX_ALL_SHARE stocks', () => {
  const mixedUniverse = [
    ...KMI30_UNIVERSE,
    {
      ...KMI30_UNIVERSE[0],
      symbol: 'HBL',
      name: 'Habib Bank Limited',
      sector: 'Commercial Banks',
      shariahCategory: 'Commercial Banks',
      indexMembership: 'PSX_ALL_SHARE' as const,
      compliantStatus: 'PSX Listed' as const,
      psxIndexWeightPct: 9.5,
    },
    {
      ...KMI30_UNIVERSE[0],
      symbol: 'MCB_CONV',
      name: 'Conventional Bank Test',
      sector: 'Commercial Banks',
      shariahCategory: 'Commercial Banks',
      indexMembership: 'KMI_ALL_SHARE' as const,
      compliantStatus: 'KMI All-Share' as const,
      psxIndexWeightPct: 8.0,
    },
  ];
  assert.equal(isShariahCompliantStock(mixedUniverse[mixedUniverse.length - 1]), false);
  assert.equal(isShariahCompliantStock(mixedUniverse[mixedUniverse.length - 2]), false);
  const { suggestions } = suggestDiversificationAdditions(DEMO_HOLDINGS, mixedUniverse, 20);
  const symbols = suggestions.map((s) => s.stock.symbol);
  assert.equal(symbols.includes('HBL'), false);
  assert.equal(symbols.includes('MCB_CONV'), false);
});

test('PQFT Mahana Bachat Takaful Flexi Plan-Silver is never overwritten by PQIIF MUFAP NAV', () => {
  const flexiFund = {
    id: 'pqft_flexi_silver',
    ownerId: 'demo',
    provider: 'PQFT' as const,
    fundName: 'Mahana Bachat Takaful Flexi Plan-Silver',
    accountType: 'MUTUAL_FUND' as const,
    riskProfile: 'LOW_RISK_SHARIAH' as const,
    units: 448.4511,
    nav: 891.959,
    investedAmount: 400000,
    currentValue: 400000,
    purchaseDate: '2026-08-01',
    lastUpdatedSource: 'MANUAL' as const,
  };

  assert.equal(isTakafulOrFlexiPlanName(flexiFund.fundName), true);
  assert.equal(matchMufapReferenceForAccount(flexiFund, MUFAP_REFERENCE_FUNDS), undefined);

  const reval = revalueFundsWithMufapNavs([flexiFund], MUFAP_REFERENCE_FUNDS);
  assert.equal(reval.updatedFunds.length, 0);
  assert.equal(reval.nextFunds[0].currentValue, 400000);
  assert.equal(reval.nextFunds[0].nav, 891.959);
});

test('computeFundReturnMetrics & computeAggregateFundsReturnMetrics report consolidated % and annualized %', () => {
  // 10% consolidated gain over 182.5 days => ~21% annualized
  const halfYear = computeFundReturnMetrics(100000, 110000, '2026-06-15', '2026-12-14');
  assert.equal(halfYear.profitLoss, 10000);
  assert.equal(halfYear.consolidatedReturnPct, 10);
  assert.ok(halfYear.annualizedReturnPct > 20 && halfYear.annualizedReturnPct < 22.5);

  const agg = computeAggregateFundsReturnMetrics(
    [
      {
        id: 'f1',
        ownerId: 'demo',
        provider: 'PQFT',
        fundName: 'Low-Risk Income',
        accountType: 'MUTUAL_FUND',
        riskProfile: 'LOW_RISK_SHARIAH',
        units: 100,
        nav: 1100,
        investedAmount: 100000,
        currentValue: 110000,
        purchaseDate: '2026-06-15',
        lastUpdatedSource: 'MANUAL',
      },
    ],
    '2026-12-14',
  );
  assert.equal(agg.consolidatedReturnPct, 10);
  assert.ok(agg.annualizedReturnPct > 20);
});

test('getShariahTop40Stocks strictly returns Shariah-compliant PSX stocks capped at 40', () => {
  const extraNonShariah = {
    ...KMI30_UNIVERSE[0],
    symbol: 'CONV_GIANT',
    name: 'Conventional Bank Giant',
    sector: 'Commercial Banks',
    shariahCategory: 'Commercial Banks',
    indexMembership: 'PSX_ALL_SHARE' as const,
    ratios: { ...KMI30_UNIVERSE[0].ratios, marketCapBln: 9999 },
  };
  const top40 = getShariahTop40Stocks([...KMI30_UNIVERSE, extraNonShariah]);
  assert.ok(top40.length <= 40 && top40.length > 0);
  assert.equal(isShariahTop40Symbol('MEBL', [...KMI30_UNIVERSE, extraNonShariah]), true);
  assert.equal(isShariahTop40Symbol('CONV_GIANT', [...KMI30_UNIVERSE, extraNonShariah]), false);
});

test('Pak-Qatar Family Takaful auto-syncs with MUFAP while Flexi/Bachat plans stay protected unless linked', () => {
  const pqftAccount = {
    id: 'pqft_live',
    ownerId: 'demo',
    provider: 'PQFT' as const,
    fundName: 'Pak-Qatar Family Takaful',
    accountType: 'MUTUAL_FUND' as const,
    riskProfile: 'LOW_RISK_SHARIAH' as const,
    units: 4042.1,
    nav: 100.0,
    investedAmount: 400000,
    currentValue: 404210,
    purchaseDate: '2026-01-01',
    lastUpdatedSource: 'MANUAL' as const,
  };

  assert.equal(isTakafulOrFlexiPlanName(pqftAccount.fundName), false);
  const matched = matchMufapReferenceForAccount(pqftAccount, MUFAP_REFERENCE_FUNDS);
  assert.ok(matched, 'Should match a Pak-Qatar MUFAP fund automatically');

  const reval = revalueFundsWithMufapNavs([pqftAccount], MUFAP_REFERENCE_FUNDS);
  assert.equal(reval.updatedFunds.length, 1);
  assert.equal(reval.nextFunds[0].lastUpdatedSource, 'MUFAP_SYNC');
  assert.ok(reval.nextFunds[0].nav > 100);
});

test('computeFullNetWorthSummary includes Gold, Bank Cash, National Savings & Real Estate personal assets', () => {
  const net = computeFullNetWorthSummary({
    allHoldings: DEMO_HOLDINGS,
    allFunds: DEMO_FUNDS,
    allPortfolios: [
      { id: 'default', ownerId: 'demo', name: 'Main', description: '', freeCash: 50000, createdAt: '2026-01-01' },
    ],
    universeMap: KMI30_MAP,
    loans: [],
    wealthSettings: {
      id: 'default',
      ownerId: 'demo',
      emergencyFundManual: 0,
      emergencyTargetMonths: 6,
      retirementFundManual: 0,
      monthlySalary: 300000,
      monthlyExpenses: 150000,
      extraMonthlyInvestment: 50000,
      currentAge: 32,
      retirementAge: 58,
      expectedAnnualReturnPct: 18,
      inflationPct: 9,
      safeWithdrawalPct: 4,
    },
    goldTola24kPkr: 290000,
    personalAssets: [
      {
        id: 'pa_gold',
        ownerId: 'demo',
        category: 'GOLD_SILVER',
        name: '24K Gold Biscuits',
        quantity: 2,
        unitLabel: 'Tola',
        unitPricePkr: 280000,
        currentValue: 560000,
        investedAmount: 500000,
        institutionOrLocation: 'Home Locker',
        purchaseDate: '2025-05-01',
        autoSyncMarket: true,
        note: '',
      },
      {
        id: 'pa_bank',
        ownerId: 'demo',
        category: 'BANK_CASH',
        name: 'Meezan Savings Account',
        quantity: 1,
        unitLabel: 'PKR',
        unitPricePkr: 350000,
        currentValue: 350000,
        investedAmount: 350000,
        institutionOrLocation: 'Meezan Bank',
        purchaseDate: '2026-01-01',
        autoSyncMarket: false,
        note: '',
      },
    ],
  });

  // 2 tolas * 290,000 live rate = 580,000 + 350,000 bank = 930,000
  assert.equal(net.goldSilverTotal, 580000);
  assert.equal(net.bankCashTotal, 350000);
  assert.equal(net.personalAssetsTotal, 930000);
  assert.ok(net.netWorth > 2500000);
});









