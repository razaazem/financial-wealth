import type {
  CapitalAllocationMode,
  CapitalDeploymentPlan,
  ChartTimeframe,
  DividendAnnouncement,
  DividendRecord,
  DiversificationSuggestion,
  EvaluatedAlert,
  ExtractedFundDraft,
  ExtractedHoldingDraft,
  ExtractedNavUpdate,
  FireProjectionResult,
  FireProjectionRow,
  FullNetWorthSummary,
  FundAccount,
  FundAssetSlice,
  FundProvider,
  FundTaxProjectionSummary,
  FundTaxYearMilestone,
  HoldingSource,
  Kmi30Stock,
  LoanRecord,
  LookThroughStockExposure,
  MonthlyDividendPoint,
  MufapFundNav,
  PersonalAsset,
  PortfolioAccount,
  PortfolioSeriesPoint,
  PortfolioShariahAnalysis,
  PortfolioStrategyType,
  PortfolioSummary,
  PriceAlert,
  PsxHolding,
  PsxIndexCode,
  PsxIndexQuote,
  RebalancePlanSummary,
  RebalanceRow,
  RebalanceStrategy,
  RetirementProjectionResult,
  SalaryExpenseBudgetResult,
  SalaryInvestmentPlan,
  SectorClusterStock,
  SectorComplianceCluster,
  ShariahCategorySlice,
  ShariahScreening,
  SunburstSectorNode,
  TaxFilerStatus,
  TradeSide,
  TradeTransaction,
  WealthSettings,
} from '../types/portfolio';
import { DEFAULT_PSX_INDICES } from '../data/kmi30Universe';

export function getWhtRate(taxFilerStatus: TaxFilerStatus): number {
  return taxFilerStatus === 'FILER' ? 0.15 : 0.3;
}

export function calculateDividendTax(
  dps: number,
  sharesHeld: number,
  taxFilerStatus: TaxFilerStatus,
): { grossAmount: number; whtRate: number; netAmount: number } {
  const safeDps = Math.max(0, Number.isFinite(dps) ? dps : 0);
  const safeShares = Math.max(0, Number.isFinite(sharesHeld) ? sharesHeld : 0);
  const grossAmount = Number((safeDps * safeShares).toFixed(2));
  const whtRate = getWhtRate(taxFilerStatus);
  const netAmount = Number((grossAmount * (1 - whtRate)).toFixed(2));
  return { grossAmount, whtRate, netAmount };
}

export function getDistinctHoldingSymbols(holdings: PsxHolding[]): string[] {
  return Array.from(new Set(holdings.map((h) => h.symbol.trim().toUpperCase()).filter(Boolean)));
}

export function canAddNewStock(
  holdings: PsxHolding[],
  candidateSymbol: string,
  _maxStockCap?: number,
): { allowed: boolean; reason: string; currentDistinctCount: number } {
  const normalized = candidateSymbol.trim().toUpperCase();
  const distinct = getDistinctHoldingSymbols(holdings);
  if (!normalized) {
    return {
      allowed: false,
      reason: 'Stock symbol is required.',
      currentDistinctCount: distinct.length,
    };
  }
  if (distinct.includes(normalized)) {
    return {
      allowed: true,
      reason: `${normalized} is already in your portfolio; adding shares updates your ${distinct.length}-stock position.`,
      currentDistinctCount: distinct.length,
    };
  }
  return {
    allowed: true,
    reason: `Adding ${normalized} brings your portfolio to ${distinct.length + 1} distinct stocks.`,
    currentDistinctCount: distinct.length,
  };
}

export function calculatePortfolioSummary(
  holdings: PsxHolding[],
  funds: FundAccount[],
  dividends: DividendRecord[],
  universeMap: Record<string, Kmi30Stock>,
  taxFilerStatus: TaxFilerStatus,
  minStockTarget = 10,
  maxStockCap = 12,
  freeCash = 0,
): PortfolioSummary {
  let psxMarketValue = 0;
  let psxCostBasis = 0;
  let projectedAnnualDividendGross = 0;
  let shariahPurificationDue = 0;

  for (const h of holdings) {
    const quote = universeMap[h.symbol];
    const livePrice = quote ? quote.price : h.currentPrice;
    const mv = h.shares * livePrice;
    const cost = h.shares * h.avgCost;
    psxMarketValue += mv;
    psxCostBasis += cost;

    const annualDps = quote?.lastDps ?? 0;
    const annualGross = h.shares * annualDps;
    projectedAnnualDividendGross += annualGross;

    const purifPct = quote?.shariahScreening.charityPurificationPct ?? 0;
    shariahPurificationDue += annualGross * (purifPct / 100);
  }

  let fundsTotalValue = 0;
  let fundsTotalInvested = 0;
  for (const f of funds) {
    fundsTotalValue += f.currentValue;
    fundsTotalInvested += f.investedAmount;
  }

  const whtRate = getWhtRate(taxFilerStatus);
  const projectedAnnualDividendNet = projectedAnnualDividendGross * (1 - whtRate);

  let receivedDividendsNet = 0;
  let upcomingDividendsNet = 0;
  for (const d of dividends) {
    if (d.status === 'RECEIVED') {
      receivedDividendsNet += d.netAmount;
    } else if (d.status === 'UPCOMING') {
      upcomingDividendsNet += d.netAmount;
    }
  }

  const psxUnrealizedPnl = psxMarketValue - psxCostBasis;
  const psxUnrealizedPnlPct = psxCostBasis > 0 ? (psxUnrealizedPnl / psxCostBasis) * 100 : 0;

  const fundsPnl = fundsTotalValue - fundsTotalInvested;
  const fundsPnlPct = fundsTotalInvested > 0 ? (fundsPnl / fundsTotalInvested) * 100 : 0;

  const portfolioDividendYieldPct =
    psxMarketValue > 0 ? (projectedAnnualDividendNet / psxMarketValue) * 100 : 0;

  const distinctStockCount = getDistinctHoldingSymbols(holdings).length;
  let stockCapStatus: PortfolioSummary['stockCapStatus'] = 'OPTIMAL_10_12';
  if (distinctStockCount < minStockTarget) {
    stockCapStatus = 'UNDER_TARGET';
  } else if (distinctStockCount > maxStockCap) {
    stockCapStatus = 'OVER_CAP';
  }

  const safeFreeCash = Math.max(0, Number.isFinite(freeCash) ? freeCash : 0);
  const totalNetWorth = Number((psxMarketValue + fundsTotalValue).toFixed(2));
  const totalWealthInclCash = Number((totalNetWorth + safeFreeCash).toFixed(2));

  return {
    totalNetWorth,
    freeCash: Number(safeFreeCash.toFixed(2)),
    totalWealthInclCash,
    psxMarketValue: Number(psxMarketValue.toFixed(2)),
    psxCostBasis: Number(psxCostBasis.toFixed(2)),
    psxUnrealizedPnl: Number(psxUnrealizedPnl.toFixed(2)),
    psxUnrealizedPnlPct: Number(psxUnrealizedPnlPct.toFixed(2)),
    fundsTotalValue: Number(fundsTotalValue.toFixed(2)),
    fundsTotalInvested: Number(fundsTotalInvested.toFixed(2)),
    fundsPnl: Number(fundsPnl.toFixed(2)),
    fundsPnlPct: Number(fundsPnlPct.toFixed(2)),
    receivedDividendsNet: Number(receivedDividendsNet.toFixed(2)),
    upcomingDividendsNet: Number(upcomingDividendsNet.toFixed(2)),
    projectedAnnualDividendNet: Number(projectedAnnualDividendNet.toFixed(2)),
    portfolioDividendYieldPct: Number(portfolioDividendYieldPct.toFixed(2)),
    shariahPurificationDue: Number(shariahPurificationDue.toFixed(2)),
    distinctStockCount,
    stockCapStatus,
  };
}

export function computeShariahCategoryBreakdown(
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): ShariahCategorySlice[] {
  const byCategory = new Map<
    string,
    { marketValue: number; costBasis: number; symbols: Set<string> }
  >();
  let totalMarketValue = 0;

  for (const h of holdings) {
    const quote = universeMap[h.symbol];
    const price = quote ? quote.price : h.currentPrice;
    const mv = h.shares * price;
    const cost = h.shares * h.avgCost;
    totalMarketValue += mv;

    const category = quote?.shariahCategory || h.shariahCategory || 'Other Shariah';
    const existing = byCategory.get(category) ?? {
      marketValue: 0,
      costBasis: 0,
      symbols: new Set<string>(),
    };
    existing.marketValue += mv;
    existing.costBasis += cost;
    existing.symbols.add(h.symbol);
    byCategory.set(category, existing);
  }

  return Array.from(byCategory.entries())
    .map(([category, data]) => ({
      category,
      marketValue: Number(data.marketValue.toFixed(2)),
      costBasis: Number(data.costBasis.toFixed(2)),
      weightPct:
        totalMarketValue > 0 ? Number(((data.marketValue / totalMarketValue) * 100).toFixed(2)) : 0,
      stockCount: data.symbols.size,
      symbols: Array.from(data.symbols),
    }))
    .sort((a, b) => b.marketValue - a.marketValue);
}

export function evaluateAlerts(
  alerts: PriceAlert[],
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): EvaluatedAlert[] {
  const distinctCount = getDistinctHoldingSymbols(holdings).length;
  const holdingPriceMap = new Map<string, number>();
  for (const h of holdings) {
    holdingPriceMap.set(h.symbol, h.currentPrice);
  }

  return alerts.map((alert) => {
    if (!alert.isActive) {
      return {
        alert,
        triggered: false,
        currentMetricValue: 0,
        reason: 'Alert paused',
      };
    }

    if (alert.alertType === 'HOLDING_CAP') {
      const triggered = distinctCount >= alert.threshold;
      return {
        alert,
        triggered,
        currentMetricValue: distinctCount,
        reason: triggered
          ? `Active holdings (${distinctCount}) reached cap (${alert.threshold})`
          : `Active holdings (${distinctCount}/${alert.threshold}) within limit`,
      };
    }

    const quote = universeMap[alert.symbol];
    const livePrice = quote?.price ?? holdingPriceMap.get(alert.symbol) ?? 0;

    if (alert.alertType === 'PRICE_ABOVE') {
      const triggered = livePrice > 0 && livePrice >= alert.threshold;
      return {
        alert,
        triggered,
        currentMetricValue: livePrice,
        reason: triggered
          ? `${alert.symbol} at PKR ${livePrice.toFixed(2)} >= target ${alert.threshold.toFixed(2)}`
          : `${alert.symbol} at PKR ${livePrice.toFixed(2)} (target >= ${alert.threshold.toFixed(2)})`,
      };
    }

    if (alert.alertType === 'PRICE_BELOW') {
      const triggered = livePrice > 0 && livePrice <= alert.threshold;
      return {
        alert,
        triggered,
        currentMetricValue: livePrice,
        reason: triggered
          ? `${alert.symbol} dropped to PKR ${livePrice.toFixed(2)} <= ${alert.threshold.toFixed(2)}`
          : `${alert.symbol} at PKR ${livePrice.toFixed(2)} (watch <= ${alert.threshold.toFixed(2)})`,
      };
    }

    const divYield = quote?.ratios.dividendYieldPct ?? 0;
    const triggered = divYield >= alert.threshold;
    return {
      alert,
      triggered,
      currentMetricValue: divYield,
      reason: triggered
        ? `${alert.symbol} yield ${divYield.toFixed(2)}% >= ${alert.threshold.toFixed(2)}%`
        : `${alert.symbol} yield ${divYield.toFixed(2)}% (target >= ${alert.threshold.toFixed(2)}%)`,
    };
  });
}

export function parseInvestifyCsv(
  rawText: string,
  universeMap: Record<string, Kmi30Stock>,
): ExtractedHoldingDraft[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ExtractedHoldingDraft[] = [];

  for (const line of lines) {
    const parts = line.split(/[,\t;]+/).map((p) => p.trim().replace(/^"|"$/g, ''));
    if (parts.length < 2) continue;

    const maybeSymbol = parts[0].toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!maybeSymbol || maybeSymbol === 'SYMBOL' || maybeSymbol === 'TICKER') {
      continue;
    }

    const numericValues = parts
      .slice(1)
      .map((token) => Number(token.replace(/PKR|RS\.?|,/gi, '').trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    if (numericValues.length === 0) continue;

    const shares = numericValues[0];
    const quote = universeMap[maybeSymbol];
    const avgCost = numericValues[1] ?? quote?.price ?? 0;
    const currentPrice = numericValues[2] ?? quote?.price ?? avgCost;

    results.push({
      symbol: maybeSymbol,
      name: quote?.name ?? maybeSymbol,
      shares,
      avgCost,
      currentPrice,
    });
  }

  return results;
}

export function formatPkr(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `PKR ${safe.toLocaleString('en-PK', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function isKmi30RulesPassed(screening: ShariahScreening): boolean {
  return (
    screening.debtToAssetsPct < 37 &&
    screening.nonCompliantInvPct < 33 &&
    screening.nonCompliantIncomePct < 5 &&
    screening.illiquidAssetsPct >= 25
  );
}

export function computePortfolioShariahAnalysis(
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): PortfolioShariahAnalysis {
  let totalEquityValue = 0;
  let kmiVerifiedCount = 0;
  let nonKmiCount = 0;
  let allFourRulesPassCount = 0;
  let totalAnnualPurificationPkr = 0;

  let sumPe = 0;
  let sumPb = 0;
  let sumRoe = 0;
  let sumRoa = 0;
  let sumYield = 0;
  let sumPayout = 0;
  let sumDe = 0;
  let sumCr = 0;
  let sumDebtAssets = 0;
  let sumNonCompInv = 0;
  let sumNonCompInc = 0;
  let sumIlliquid = 0;
  let sumPurifPct = 0;
  let ratioWeightBase = 0;

  const clusterMap = new Map<string, SectorClusterStock[]>();

  const rowsWithMv = holdings.map((h) => {
    const quote = universeMap[h.symbol];
    const livePrice = quote ? quote.price : h.currentPrice;
    const marketValue = h.shares * livePrice;
    totalEquityValue += marketValue;
    return { holding: h, quote, livePrice, marketValue };
  });

  for (const row of rowsWithMv) {
    const { holding, quote, livePrice, marketValue } = row;
    const weightPct = totalEquityValue > 0 ? (marketValue / totalEquityValue) * 100 : 0;
    const annualDividendGross = holding.shares * (quote?.lastDps ?? 0);
    const purifPct = quote?.shariahScreening.charityPurificationPct ?? 0;
    const annualPurifPkr = annualDividendGross * (purifPct / 100);
    totalAnnualPurificationPkr += annualPurifPkr;

    const shariahPass = quote ? isKmi30RulesPassed(quote.shariahScreening) : holding.isKmi30;
    if (quote || holding.isKmi30) {
      kmiVerifiedCount += 1;
    } else {
      nonKmiCount += 1;
    }
    if (shariahPass) {
      allFourRulesPassCount += 1;
    }

    if (quote && marketValue > 0) {
      ratioWeightBase += marketValue;
      sumPe += quote.ratios.peRatio * marketValue;
      sumPb += quote.ratios.pbRatio * marketValue;
      sumRoe += quote.ratios.roePct * marketValue;
      sumRoa += quote.ratios.roaPct * marketValue;
      sumYield += quote.ratios.dividendYieldPct * marketValue;
      sumPayout += quote.ratios.payoutRatioPct * marketValue;
      sumDe += quote.ratios.debtToEquity * marketValue;
      sumCr += quote.ratios.currentRatio * marketValue;
      sumDebtAssets += quote.shariahScreening.debtToAssetsPct * marketValue;
      sumNonCompInv += quote.shariahScreening.nonCompliantInvPct * marketValue;
      sumNonCompInc += quote.shariahScreening.nonCompliantIncomePct * marketValue;
      sumIlliquid += quote.shariahScreening.illiquidAssetsPct * marketValue;
      sumPurifPct += quote.shariahScreening.charityPurificationPct * marketValue;
    }

    const category = quote?.shariahCategory || holding.shariahCategory || 'Other Shariah';
    const list = clusterMap.get(category) ?? [];
    list.push({
      holding,
      quote,
      livePrice,
      marketValue: Number(marketValue.toFixed(2)),
      weightPct: Number(weightPct.toFixed(2)),
      peRatio: quote?.ratios.peRatio ?? 0,
      eps: quote?.ratios.eps ?? 0,
      roePct: quote?.ratios.roePct ?? 0,
      dividendYieldPct: quote?.ratios.dividendYieldPct ?? 0,
      debtToAssetsPct: quote?.shariahScreening.debtToAssetsPct ?? 0,
      nonCompliantIncomePct: quote?.shariahScreening.nonCompliantIncomePct ?? 0,
      charityPurificationPct: purifPct,
      annualPurificationPkr: Number(annualPurifPkr.toFixed(2)),
      shariahPass,
    });
    clusterMap.set(category, list);
  }

  const div = (num: number) => (ratioWeightBase > 0 ? Number((num / ratioWeightBase).toFixed(2)) : 0);

  const sectorClusters: SectorComplianceCluster[] = Array.from(clusterMap.entries())
    .map(([category, stocks]) => {
      const clusterMv = stocks.reduce((acc, s) => acc + s.marketValue, 0);
      const safeMv = clusterMv > 0 ? clusterMv : 1;
      const clusterWeight =
        totalEquityValue > 0 ? Number(((clusterMv / totalEquityValue) * 100).toFixed(2)) : 0;
      const weightedPe = Number(
        (stocks.reduce((acc, s) => acc + s.peRatio * s.marketValue, 0) / safeMv).toFixed(2),
      );
      const weightedRoePct = Number(
        (stocks.reduce((acc, s) => acc + s.roePct * s.marketValue, 0) / safeMv).toFixed(1),
      );
      const weightedYieldPct = Number(
        (stocks.reduce((acc, s) => acc + s.dividendYieldPct * s.marketValue, 0) / safeMv).toFixed(
          2,
        ),
      );
      const weightedDebtToAssetsPct = Number(
        (stocks.reduce((acc, s) => acc + s.debtToAssetsPct * s.marketValue, 0) / safeMv).toFixed(1),
      );

      return {
        category,
        marketValue: Number(clusterMv.toFixed(2)),
        weightPct: clusterWeight,
        weightedPe,
        weightedRoePct,
        weightedYieldPct,
        weightedDebtToAssetsPct,
        stocks: stocks.sort((a, b) => b.marketValue - a.marketValue),
      };
    })
    .sort((a, b) => b.marketValue - a.marketValue);

  return {
    totalEquityValue: Number(totalEquityValue.toFixed(2)),
    kmiVerifiedCount,
    nonKmiCount,
    allFourRulesPassCount,
    weightedPe: div(sumPe),
    weightedPb: div(sumPb),
    weightedRoePct: div(sumRoe),
    weightedRoaPct: div(sumRoa),
    weightedYieldPct: div(sumYield),
    weightedPayoutPct: div(sumPayout),
    weightedDebtToEquity: div(sumDe),
    weightedCurrentRatio: div(sumCr),
    weightedDebtToAssetsPct: div(sumDebtAssets),
    weightedNonCompliantInvPct: div(sumNonCompInv),
    weightedNonCompliantIncomePct: div(sumNonCompInc),
    weightedIlliquidAssetsPct: div(sumIlliquid),
    weightedPurificationPct: div(sumPurifPct),
    totalAnnualPurificationPkr: Number(totalAnnualPurificationPkr.toFixed(2)),
    sectorClusters,
  };
}

function normalizeFundKeywords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['fund', 'plan', 'islamic', 'shariah', 'limited', 'vps'].includes(w));
}

export function findMatchingFundAccount(
  existingFunds: FundAccount[],
  candidateName: string,
  candidateProvider: FundProvider,
): FundAccount | undefined {
  const cleanCandidate = candidateName.trim().toLowerCase();
  const exact = existingFunds.find((f) => f.fundName.trim().toLowerCase() === cleanCandidate);
  if (exact) return exact;

  const keywords = normalizeFundKeywords(candidateName);
  const sameProviderFunds = existingFunds.filter((f) => f.provider === candidateProvider);
  const pool = sameProviderFunds.length > 0 ? sameProviderFunds : existingFunds;

  let bestMatch: FundAccount | undefined;
  let bestScore = 0;

  for (const fund of pool) {
    const targetText = fund.fundName.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (targetText.includes(kw)) score += 1;
    }
    if (candidateProvider === 'MAHAANA') {
      const isCandidateEq = cleanCandidate.includes('equity') || cleanCandidate.includes('miietf');
      const isFundEq = targetText.includes('equity') || targetText.includes('miietf');
      const isCandidateMm =
        cleanCandidate.includes('money market') || cleanCandidate.includes('cash') || cleanCandidate.includes('save');
      const isFundMm =
        targetText.includes('money market') || targetText.includes('cash') || targetText.includes('save');
      if (isCandidateEq !== isFundEq && (isCandidateEq || isFundEq)) {
        score = Math.max(0, score - 2);
      }
      if (isCandidateMm && isFundMm) {
        score += 2;
      }
    }
    if (score > bestScore && score >= 1) {
      bestScore = score;
      bestMatch = fund;
    }
  }

  return bestMatch;
}

export function reconcileFundImports(
  existingFunds: FundAccount[],
  importedFunds: ExtractedFundDraft[],
  navUpdates: ExtractedNavUpdate[] = [],
): {
  updatedFunds: FundAccount[];
  newFundDrafts: Omit<FundAccount, 'id' | 'ownerId'>[];
} {
  const working = existingFunds.map((f) => ({ ...f }));
  const updatedIds = new Set<string>();
  const newFundDrafts: Omit<FundAccount, 'id' | 'ownerId'>[] = [];

  for (const draft of importedFunds) {
    const match = findMatchingFundAccount(working, draft.fundName, draft.provider);
    if (match) {
      const nextUnits = draft.units > 0 ? draft.units : match.units;
      const nextNav = draft.nav > 0 ? draft.nav : match.nav;
      const nextValue =
        draft.currentValue > 0
          ? Number(draft.currentValue.toFixed(2))
          : Number((nextUnits * nextNav).toFixed(2));
      const nextInvested =
        draft.investedAmount > 0 ? draft.investedAmount : match.investedAmount;

      match.units = Number(nextUnits.toFixed(4));
      match.nav = Number(nextNav.toFixed(4));
      match.currentValue = nextValue;
      match.investedAmount = Number(nextInvested.toFixed(2));
      match.lastUpdatedSource = 'SNAP_UPLOAD';
      updatedIds.add(match.id);
    } else {
      const safeUnits = draft.units > 0 ? draft.units : draft.nav > 0 ? draft.currentValue / draft.nav : 0;
      const safeNav = draft.nav > 0 ? draft.nav : safeUnits > 0 ? draft.currentValue / safeUnits : 100;
      const safeCurrentValue =
        draft.currentValue > 0
          ? Number(draft.currentValue.toFixed(2))
          : Number((safeUnits * safeNav).toFixed(2));
      newFundDrafts.push({
        provider: draft.provider,
        fundName: draft.fundName,
        accountType: draft.accountType,
        riskProfile: draft.riskProfile,
        units: Number(safeUnits.toFixed(4)),
        nav: Number(safeNav.toFixed(4)),
        investedAmount: Number((draft.investedAmount > 0 ? draft.investedAmount : safeCurrentValue).toFixed(2)),
        currentValue: safeCurrentValue,
        lastUpdatedSource: 'SNAP_UPLOAD',
      });
    }
  }

  for (const navUpdate of navUpdates) {
    if (navUpdate.nav <= 0) continue;
    const match = findMatchingFundAccount(working, navUpdate.fundName, navUpdate.provider);
    if (match) {
      match.nav = Number(navUpdate.nav.toFixed(4));
      match.currentValue = Number((match.units * navUpdate.nav).toFixed(2));
      match.lastUpdatedSource = 'SNAP_UPLOAD';
      updatedIds.add(match.id);
    }
  }

  return {
    updatedFunds: working.filter((f) => updatedIds.has(f.id)),
    newFundDrafts,
  };
}

export function computeTargetWeights(
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
  strategy: RebalanceStrategy,
  customWeights: Record<string, number> = {},
): Record<string, number> {
  if (holdings.length === 0) return {};

  const rawScores: Record<string, number> = {};
  const totalBenchmark = holdings.reduce(
    (s, h) => s + Math.max(0.2, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0),
    0,
  );

  if (strategy === 'EQUAL_WEIGHT') {
    const equal = 100 / holdings.length;
    for (const h of holdings) rawScores[h.symbol] = equal;
  } else if (strategy === 'PSX_INDEX_WEIGHT') {
    for (const h of holdings) {
      const idxW = Math.max(0.2, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0);
      rawScores[h.symbol] = totalBenchmark > 0 ? (idxW / totalBenchmark) * 100 : 100 / holdings.length;
    }
  } else if (strategy === 'DIVIDEND_TILT') {
    for (const h of holdings) {
      const yieldPct = universeMap[h.symbol]?.ratios.dividendYieldPct ?? 2.0;
      rawScores[h.symbol] = Math.max(2.0, yieldPct) + 1.5;
    }
  } else if (strategy === 'SECTOR_BALANCED') {
    // Cap any single Shariah sector at 25% of portfolio and distribute inside sectors by PSX weight
    const byCat = new Map<string, PsxHolding[]>();
    for (const h of holdings) {
      const cat = universeMap[h.symbol]?.shariahCategory || h.shariahCategory || 'Other Shariah';
      const arr = byCat.get(cat) ?? [];
      arr.push(h);
      byCat.set(cat, arr);
    }
    const numCats = byCat.size;
    const maxCatCap = Math.max(25, Math.ceil(100 / Math.max(1, numCats)));
    const catWeights = new Map<string, number>();

    let remainingWeight = 100;
    const uncapped: string[] = [];
    for (const [cat, list] of byCat.entries()) {
      const rawCatBench = list.reduce(
        (s, h) => s + Math.max(0.3, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0),
        0,
      );
      const rawShare = totalBenchmark > 0 ? (rawCatBench / totalBenchmark) * 100 : 100 / numCats;
      if (rawShare > maxCatCap && numCats >= 4) {
        catWeights.set(cat, maxCatCap);
        remainingWeight -= maxCatCap;
      } else {
        catWeights.set(cat, rawShare);
        uncapped.push(cat);
      }
    }

    if (uncapped.length > 0 && remainingWeight > 0) {
      const uncappedSum = uncapped.reduce((s, c) => s + (catWeights.get(c) ?? 0), 0);
      for (const c of uncapped) {
        const w = uncappedSum > 0 ? ((catWeights.get(c) ?? 0) / uncappedSum) * remainingWeight : remainingWeight / uncapped.length;
        catWeights.set(c, w);
      }
    }

    for (const [cat, list] of byCat.entries()) {
      const catTarget = catWeights.get(cat) ?? 0;
      const catBenchSum = list.reduce(
        (s, h) => s + Math.max(0.3, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0),
        0,
      );
      for (const h of list) {
        const idxW = Math.max(0.3, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0);
        rawScores[h.symbol] = catBenchSum > 0 ? (idxW / catBenchSum) * catTarget : catTarget / list.length;
      }
    }
  } else if (strategy === 'CORE_SATELLITE') {
    // 75% Core KMI-30 leaders (by market cap / PSX index weight), 25% Satellite high-alpha positions
    const ranked = [...holdings].sort((a, b) => {
      const wa = universeMap[a.symbol]?.psxIndexWeightPct ?? 0.5;
      const wb = universeMap[b.symbol]?.psxIndexWeightPct ?? 0.5;
      return wb - wa;
    });
    const coreCount = Math.max(1, Math.ceil(ranked.length * 0.55));
    const coreList = ranked.slice(0, coreCount);
    const satList = ranked.slice(coreCount);
    const coreBenchSum = coreList.reduce(
      (s, h) => s + Math.max(0.5, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0),
      0,
    );

    if (satList.length === 0) {
      for (const h of coreList) {
        const w = Math.max(0.5, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0);
        rawScores[h.symbol] = coreBenchSum > 0 ? (w / coreBenchSum) * 100 : 100 / coreList.length;
      }
    } else {
      for (const h of coreList) {
        const w = Math.max(0.5, universeMap[h.symbol]?.psxIndexWeightPct ?? 1.0);
        rawScores[h.symbol] = coreBenchSum > 0 ? (w / coreBenchSum) * 75 : 75 / coreList.length;
      }
      const satScores = satList.map((h) => {
        const q = universeMap[h.symbol];
        const roe = Math.max(5, q?.ratios.roePct ?? 14);
        const yld = Math.max(1, q?.ratios.dividendYieldPct ?? 4);
        return roe * 0.6 + yld * 1.4;
      });
      const satSum = satScores.reduce((a, b) => a + b, 0);
      satList.forEach((h, idx) => {
        rawScores[h.symbol] = satSum > 0 ? (satScores[idx] / satSum) * 25 : 25 / satList.length;
      });
    }
  } else if (strategy === 'RISK_PARITY') {
    // Inverse-volatility risk parity proxy using 52W trading spread & debt stability
    for (const h of holdings) {
      const q = universeMap[h.symbol];
      const liveP = Math.max(1, q?.price ?? h.currentPrice);
      const hi = q?.high52w && q.high52w > liveP ? q.high52w : liveP * 1.2;
      const lo = q?.low52w && q.low52w > 0 && q.low52w < liveP ? q.low52w : liveP * 0.8;
      const spreadPct = Math.max(0.14, (hi - lo) / liveP);
      const debtPenalty = 1 + Math.max(0, (q?.ratios.debtToEquity ?? 0.3) * 0.25);
      const volProxy = spreadPct * debtPenalty;
      rawScores[h.symbol] = 1 / volProxy;
    }
  } else if (strategy === 'BARBELL') {
    // 70% Safe Defensive High-Dividend / Large-Cap Core + 30% High-Growth / Cyclical Alpha (skipping weak middle)
    const scored = holdings.map((h) => {
      const q = universeMap[h.symbol];
      const yld = q?.ratios.dividendYieldPct ?? 4;
      const mcap = q?.ratios.marketCapBln ?? 50;
      const debt = q?.ratios.debtToEquity ?? 0.3;
      const defensiveScore = yld * 2.2 + Math.min(20, mcap / 35) - debt * 3;
      const growthScore = (q?.ratios.roePct ?? 15) + Math.max(0, q?.oneYearChangePct ?? 10) * 0.5;
      return { holding: h, defensiveScore, growthScore };
    });

    if (scored.length <= 2) {
      for (const item of scored) {
        rawScores[item.holding.symbol] = 100 / scored.length;
      }
    } else {
      const byDefense = [...scored].sort((a, b) => b.defensiveScore - a.defensiveScore);
      const safeCount = Math.max(1, Math.ceil(scored.length * 0.5));
      const safeSet = new Set(byDefense.slice(0, safeCount).map((x) => x.holding.symbol));
      const safeGroup = scored.filter((x) => safeSet.has(x.holding.symbol));
      const aggressiveGroup = scored.filter((x) => !safeSet.has(x.holding.symbol));

      const safeSum = safeGroup.reduce((s, x) => s + Math.max(1, x.defensiveScore), 0);
      const aggSum = aggressiveGroup.reduce((s, x) => s + Math.max(1, x.growthScore), 0);

      for (const item of safeGroup) {
        rawScores[item.holding.symbol] =
          safeSum > 0 ? (Math.max(1, item.defensiveScore) / safeSum) * 70 : 70 / safeGroup.length;
      }
      for (const item of aggressiveGroup) {
        rawScores[item.holding.symbol] =
          aggSum > 0 ? (Math.max(1, item.growthScore) / aggSum) * 30 : 30 / aggressiveGroup.length;
      }
    }
  } else {
    // CUSTOM
    for (const h of holdings) {
      const val = Number(customWeights[h.symbol]);
      rawScores[h.symbol] = Number.isFinite(val) && val > 0 ? val : 100 / holdings.length;
    }
  }

  const sum = Object.values(rawScores).reduce((a, b) => a + b, 0);
  const normalized: Record<string, number> = {};
  for (const h of holdings) {
    normalized[h.symbol] = sum > 0 ? Number(((rawScores[h.symbol] / sum) * 100).toFixed(2)) : 0;
  }
  return normalized;
}

export function computeRebalancePlan(params: {
  holdings: PsxHolding[];
  universeMap: Record<string, Kmi30Stock>;
  strategy: RebalanceStrategy;
  customWeights?: Record<string, number>;
  additionalCashPkr?: number;
  buyOnly?: boolean;
}): RebalancePlanSummary {
  const {
    holdings,
    universeMap,
    strategy,
    customWeights = {},
    additionalCashPkr = 0,
    buyOnly = false,
  } = params;

  const safeCash = Math.max(0, Number.isFinite(additionalCashPkr) ? additionalCashPkr : 0);
  const targetMap = computeTargetWeights(holdings, universeMap, strategy, customWeights);

  const enriched = holdings.map((h) => {
    const quote = universeMap[h.symbol];
    const livePrice = Math.max(0.01, quote ? quote.price : h.currentPrice);
    const currentValue = h.shares * livePrice;
    return {
      holding: h,
      quote,
      livePrice,
      currentValue,
    };
  });

  const currentEquityTotal = enriched.reduce((s, r) => s + r.currentValue, 0);
  const projectedEquityTotal = currentEquityTotal + safeCash;
  const totalBenchRaw = enriched.reduce(
    (s, r) => s + Math.max(0.2, r.quote?.psxIndexWeightPct ?? 1.0),
    0,
  );

  let rows: RebalanceRow[];

  if (buyOnly) {
    // Deploy additionalCashPkr accurately into underweight positions without selling existing holdings
    const deficits = enriched.map((r) => {
      const targetWeightPct = targetMap[r.holding.symbol] ?? 0;
      const idealTargetValue = (projectedEquityTotal * targetWeightPct) / 100;
      return Math.max(0, idealTargetValue - r.currentValue);
    });
    const totalDeficit = deficits.reduce((a, b) => a + b, 0);

    // Pass 1: Floor allocation proportional to deficit
    const shareAdds = enriched.map((r, idx) => {
      const buyBudget =
        safeCash > 0 && totalDeficit > 0 ? (deficits[idx] / totalDeficit) * safeCash : 0;
      return Math.max(0, Math.floor(buyBudget / r.livePrice));
    });

    // Pass 2: Greedy residual cash sweep so leftover cash buys whole shares of highest-deficit affordable stocks
    let spent = shareAdds.reduce((sum, qty, idx) => sum + qty * enriched[idx].livePrice, 0);
    let remaining = Math.max(0, safeCash - spent);
    while (safeCash > 0 && remaining > 0) {
      let bestIdx = -1;
      let bestRemainingDeficit = 0;
      for (let i = 0; i < enriched.length; i++) {
        const price = enriched[i].livePrice;
        if (price > remaining + 0.0001) continue;
        const targetWeightPct = targetMap[enriched[i].holding.symbol] ?? 0;
        const idealVal = (projectedEquityTotal * targetWeightPct) / 100;
        const afterVal = enriched[i].currentValue + shareAdds[i] * price;
        const remDeficit = idealVal - afterVal;
        if (remDeficit > bestRemainingDeficit) {
          bestRemainingDeficit = remDeficit;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      shareAdds[bestIdx] += 1;
      spent += enriched[bestIdx].livePrice;
      remaining = Math.max(0, safeCash - spent);
    }

    rows = enriched.map((r, idx) => {
      const currentWeightPct =
        currentEquityTotal > 0 ? (r.currentValue / currentEquityTotal) * 100 : 0;
      const psxBenchmarkWeightPct =
        totalBenchRaw > 0
          ? ((Math.max(0.2, r.quote?.psxIndexWeightPct ?? 1.0)) / totalBenchRaw) * 100
          : 0;
      const targetWeightPct = targetMap[r.holding.symbol] ?? 0;
      const driftPct = currentWeightPct - targetWeightPct;
      const idealTargetValue = Number(((projectedEquityTotal * targetWeightPct) / 100).toFixed(2));

      const deltaShares = shareAdds[idx];
      const deltaPkr = Number((deltaShares * r.livePrice).toFixed(2));
      const targetShares = r.holding.shares + deltaShares;
      const targetValue = Number((targetShares * r.livePrice).toFixed(2));

      return {
        symbol: r.holding.symbol,
        name: r.holding.name,
        shariahCategory: r.quote?.shariahCategory || r.holding.shariahCategory,
        livePrice: r.livePrice,
        currentShares: r.holding.shares,
        currentValue: Number(r.currentValue.toFixed(2)),
        currentWeightPct: Number(currentWeightPct.toFixed(2)),
        psxBenchmarkWeightPct: Number(psxBenchmarkWeightPct.toFixed(2)),
        targetWeightPct: Number(targetWeightPct.toFixed(2)),
        driftPct: Number(driftPct.toFixed(2)),
        idealTargetValue,
        targetValue,
        targetShares,
        deltaShares,
        deltaPkr,
        action: deltaShares > 0 ? 'BUY' : 'HOLD',
      };
    });
  } else {
    const dustLimitPkr = safeCash > 0 ? 300 : 500;
    const shareDeltas = enriched.map((r) => {
      const targetWeightPct = targetMap[r.holding.symbol] ?? 0;
      const idealTargetValue = (projectedEquityTotal * targetWeightPct) / 100;
      const idealDeltaShares = Math.round((idealTargetValue - r.currentValue) / r.livePrice);
      const minTradeShares =
        Math.abs(idealDeltaShares * r.livePrice) < dustLimitPkr ? 0 : idealDeltaShares;
      return Math.max(-r.holding.shares, minTradeShares);
    });

    rows = enriched.map((r, idx) => {
      const currentWeightPct =
        currentEquityTotal > 0 ? (r.currentValue / currentEquityTotal) * 100 : 0;
      const psxBenchmarkWeightPct =
        totalBenchRaw > 0
          ? ((Math.max(0.2, r.quote?.psxIndexWeightPct ?? 1.0)) / totalBenchRaw) * 100
          : 0;
      const targetWeightPct = targetMap[r.holding.symbol] ?? 0;
      const driftPct = currentWeightPct - targetWeightPct;
      const idealTargetValue = Number(((projectedEquityTotal * targetWeightPct) / 100).toFixed(2));

      const deltaShares = shareDeltas[idx];
      const targetShares = Math.max(0, r.holding.shares + deltaShares);
      const deltaPkr = Number((deltaShares * r.livePrice).toFixed(2));
      const targetValue = Number((targetShares * r.livePrice).toFixed(2));

      return {
        symbol: r.holding.symbol,
        name: r.holding.name,
        shariahCategory: r.quote?.shariahCategory || r.holding.shariahCategory,
        livePrice: r.livePrice,
        currentShares: r.holding.shares,
        currentValue: Number(r.currentValue.toFixed(2)),
        currentWeightPct: Number(currentWeightPct.toFixed(2)),
        psxBenchmarkWeightPct: Number(psxBenchmarkWeightPct.toFixed(2)),
        targetWeightPct: Number(targetWeightPct.toFixed(2)),
        driftPct: Number(driftPct.toFixed(2)),
        idealTargetValue,
        targetValue,
        targetShares,
        deltaShares,
        deltaPkr,
        action: deltaShares > 0 ? 'BUY' : deltaShares < 0 ? 'TRIM' : 'HOLD',
      };
    });
  }

  rows.sort((a, b) => Math.abs(b.deltaPkr) - Math.abs(a.deltaPkr));

  const totalBuyPkr = Number(
    rows.filter((r) => r.deltaPkr > 0).reduce((s, r) => s + r.deltaPkr, 0).toFixed(2),
  );
  const totalTrimPkr = Number(
    rows.filter((r) => r.deltaPkr < 0).reduce((s, r) => s + Math.abs(r.deltaPkr), 0).toFixed(2),
  );
  const actualPostValue = rows.reduce((s, r) => s + r.targetValue, 0);
  const estimatedResidualCash = Number((projectedEquityTotal - actualPostValue).toFixed(2));
  const maxDriftPct = rows.reduce((m, r) => Math.max(m, Math.abs(r.driftPct)), 0);

  return {
    strategy,
    buyOnly,
    additionalCashPkr: safeCash,
    currentEquityTotal: Number(currentEquityTotal.toFixed(2)),
    projectedEquityTotal: Number(projectedEquityTotal.toFixed(2)),
    totalBuyPkr,
    totalTrimPkr,
    estimatedResidualCash,
    maxDriftPct: Number(maxDriftPct.toFixed(2)),
    rows,
  };
}

const NON_SHARIAH_SECTOR_TOKENS = [
  'COMMERCIAL BANKS',
  'INSURANCE',
  'TOBACCO',
  'LEASING COMPANIES',
  'CLOSE - END MUTUAL FUND',
  'INV. BANKS',
];

export function isShariahCompliantStock(stock: Kmi30Stock): boolean {
  const sectorUpper = (stock.sector || '').toUpperCase();
  const catUpper = (stock.shariahCategory || '').toUpperCase();
  const isIslamicBank = catUpper.includes('ISLAMIC BANK');

  if (!isIslamicBank && NON_SHARIAH_SECTOR_TOKENS.some((tok) => sectorUpper.includes(tok) || catUpper.includes(tok))) {
    return false;
  }

  return (
    stock.indexMembership === 'KMI_30' ||
    stock.indexMembership === 'KSE_100_SHARIAH' ||
    stock.indexMembership === 'KMI_ALL_SHARE'
  );
}

export function getShariahTop40Stocks(universe: Kmi30Stock[]): Kmi30Stock[] {
  return universe
    .filter(isShariahCompliantStock)
    .sort((a, b) => {
      const aMcap = a.ratios.marketCapBln || 0;
      const bMcap = b.ratios.marketCapBln || 0;
      if (bMcap !== aMcap) return bMcap - aMcap;
      const aKmi = a.indexMembership === 'KMI_30' ? 1 : 0;
      const bKmi = b.indexMembership === 'KMI_30' ? 1 : 0;
      if (bKmi !== aKmi) return bKmi - aKmi;
      return (b.psxIndexWeightPct || 0) - (a.psxIndexWeightPct || 0);
    })
    .slice(0, 40);
}

export function isShariahTop40Symbol(symbol: string, universe: Kmi30Stock[]): boolean {
  const clean = symbol.trim().toUpperCase();
  if (!clean) return false;
  return getShariahTop40Stocks(universe).some((s) => s.symbol === clean);
}

export function suggestDiversificationAdditions(
  holdings: PsxHolding[],
  universe: Kmi30Stock[],
  maxStockCap?: number,
): {
  remainingSlots: number;
  suggestions: DiversificationSuggestion[];
} {
  const heldSet = new Set(holdings.map((h) => h.symbol.toUpperCase()));
  const shariahUniverse = universe.filter(isShariahCompliantStock);
  const remainingSlots = Math.max(0, shariahUniverse.length - heldSet.size);

  const universeMap = Object.fromEntries(universe.map((s) => [s.symbol, s]));
  const totalHoldingsVal = holdings.reduce(
    (s, h) => s + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
    0,
  );
  const portfolioCatVal = new Map<string, number>();
  for (const h of holdings) {
    const cat = universeMap[h.symbol]?.shariahCategory || h.shariahCategory;
    const mv = h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice);
    portfolioCatVal.set(cat, (portfolioCatVal.get(cat) ?? 0) + mv);
  }

  const totalUniverseWeight = shariahUniverse.reduce((s, st) => s + st.psxIndexWeightPct, 0);
  const benchCatWeight = new Map<string, number>();
  for (const st of shariahUniverse) {
    benchCatWeight.set(
      st.shariahCategory,
      (benchCatWeight.get(st.shariahCategory) ?? 0) +
        (totalUniverseWeight > 0 ? (st.psxIndexWeightPct / totalUniverseWeight) * 100 : 0),
    );
  }

  const candidates = shariahUniverse
    .filter((s) => !heldSet.has(s.symbol))
    .map((s) => {
      const catBench = benchCatWeight.get(s.shariahCategory) ?? 0;
      const catPort =
        totalHoldingsVal > 0
          ? ((portfolioCatVal.get(s.shariahCategory) ?? 0) / totalHoldingsVal) * 100
          : 0;
      const categoryGap = catBench - catPort;
      const missingBonus = catPort === 0 ? 18 : 0;
      const cappedYield = Math.min(25, Math.max(0, s.ratios.dividendYieldPct));
      const score = missingBonus + categoryGap + s.psxIndexWeightPct * 1.4 + cappedYield * 0.4;
      const membershipLabel =
        s.indexMembership === 'KMI_30'
          ? 'KMI-30'
          : s.indexMembership === 'KSE_100_SHARIAH'
            ? 'KSE-100 Shariah'
            : 'KMI All-Share';
      const reason =
        catPort === 0
          ? `Adds missing ${s.shariahCategory} sector (${catBench.toFixed(1)}% Shariah wt)`
          : categoryGap > 1
            ? `Closes ${categoryGap.toFixed(1)}% underweight in ${s.shariahCategory}`
            : `High-conviction ${membershipLabel} weight (${s.psxIndexWeightPct.toFixed(1)}%)`;

      return {
        stock: s,
        score,
        reason,
        categoryBenchmarkWeightPct: Number(catBench.toFixed(1)),
        portfolioCategoryWeightPct: Number(catPort.toFixed(1)),
        suggestedWeightPct: Number(Math.min(12, Math.max(4, s.psxIndexWeightPct)).toFixed(1)),
      };
    })
    .sort((a, b) => b.score - a.score);

  const count = maxStockCap && maxStockCap > 0 ? Math.max(6, maxStockCap) : 6;
  return {
    remainingSlots,
    suggestions: candidates.slice(0, count).map(({ score: _s, ...rest }) => rest),
  };
}

export function generatePortfolioPerformanceSeries(
  holdings: PsxHolding[],
  funds: FundAccount[],
  universeMap: Record<string, Kmi30Stock>,
  kmi30IndexPoints: number,
  timeframe: ChartTimeframe,
  indices: PsxIndexQuote[] = DEFAULT_PSX_INDICES,
): PortfolioSeriesPoint[] {
  const currentPsxValue = holdings.reduce(
    (s, h) => s + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
    0,
  );
  const psxCost = holdings.reduce((s, h) => s + h.shares * h.avgCost, 0);
  const currentFunds = funds.reduce((s, f) => s + f.currentValue, 0);
  const fundsCost = funds.reduce((s, f) => s + f.investedAmount, 0);

  const currentTotal = currentPsxValue + currentFunds;
  const startCost = Math.max(1, psxCost + fundsCost);

  const pointCount = timeframe === '1M' ? 8 : timeframe === '3M' ? 10 : timeframe === '6M' ? 12 : 12;
  const labelsMap: Record<ChartTimeframe, string[]> = {
    '1M': ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'Now'],
    '3M': ['Sep W2', 'Sep W4', 'Oct W1', 'Oct W3', 'Nov W1', 'Nov W2', 'Nov W4', 'Dec W1', 'Dec W2', 'Now'],
    '6M': ['Jul', 'Jul 15', 'Aug', 'Aug 15', 'Sep', 'Sep 15', 'Oct', 'Oct 15', 'Nov', 'Nov 15', 'Dec', 'Now'],
    '1Y': ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  };
  const labels = labelsMap[timeframe];

  const spanFactor = timeframe === '1M' ? 0.22 : timeframe === '3M' ? 0.48 : timeframe === '6M' ? 0.76 : 1.0;
  const windowStartPortfolio = Math.max(
    1,
    currentTotal - (currentTotal - startCost) * spanFactor,
  );

  const effectiveIndices = indices.length > 0 ? indices : DEFAULT_PSX_INDICES;
  const indexMap = new Map(effectiveIndices.map((idx) => [idx.code, idx]));
  const periodFactorMap: Record<ChartTimeframe, number> = {
    '1M': 0.095,
    '3M': 0.28,
    '6M': 0.52,
    '1Y': 1.0,
  };
  const periodScale = periodFactorMap[timeframe];

  const codes: PsxIndexCode[] = ['KMI30', 'KSE100', 'KMIALLSHR', 'MZNPETF', 'ALLSHR', 'PSXDIV20'];
  const defaultAnnualReturn: Record<PsxIndexCode, number> = {
    KMI30: 34.2,
    KSE100: 37.8,
    KMIALLSHR: 31.4,
    MZNPETF: 35.6,
    ALLSHR: 29.6,
    PSXDIV20: 39.5,
  };
  const phaseShift: Record<PsxIndexCode, number> = {
    KMI30: 0.7,
    KSE100: 1.4,
    KMIALLSHR: 2.1,
    MZNPETF: 1.05,
    ALLSHR: 2.8,
    PSXDIV20: 0.2,
  };

  const wavePhase = (kmi30IndexPoints % 100) / 30 + holdings.length * 0.4;

  const series: PortfolioSeriesPoint[] = [];
  for (let i = 0; i < pointCount; i++) {
    const t = pointCount > 1 ? i / (pointCount - 1) : 1;
    const isLast = i === pointCount - 1;
    const wave = isLast ? 0 : Math.sin(t * Math.PI * 2.4 + wavePhase) * 0.018 * (1 - t * 0.5);

    const portfolioValue = isLast
      ? Number(currentTotal.toFixed(0))
      : Number(
          (windowStartPortfolio + (currentTotal - windowStartPortfolio) * Math.pow(t, 0.92) * (1 + wave)).toFixed(
            0,
          ),
        );

    const portfolioReturnPct = Number(
      (((portfolioValue - windowStartPortfolio) / windowStartPortfolio) * 100).toFixed(2),
    );

    const indexValues = {} as Record<PsxIndexCode, number>;
    const indexReturnsPct = {} as Record<PsxIndexCode, number>;

    for (const code of codes) {
      const idxMeta = indexMap.get(code);
      const ytdPct = idxMeta?.ytdReturnPct ?? defaultAnnualReturn[code];
      const periodRatio = (ytdPct / 100) * periodScale;
      const idxWave = isLast
        ? 0
        : Math.cos(t * Math.PI * 2.1 + wavePhase * 0.7 + phaseShift[code]) * 0.015 * (1 - t * 0.4);
      const endVal = windowStartPortfolio * (1 + periodRatio);
      const val = isLast
        ? Number(endVal.toFixed(0))
        : Number((windowStartPortfolio + (endVal - windowStartPortfolio) * t * (1 + idxWave)).toFixed(0));
      indexValues[code] = val;
      indexReturnsPct[code] = Number(
        (((val - windowStartPortfolio) / windowStartPortfolio) * 100).toFixed(2),
      );
    }

    series.push({
      label: labels[i] ?? `P${i + 1}`,
      portfolioValue,
      benchmarkValue: indexValues.KMI30,
      portfolioReturnPct,
      benchmarkReturnPct: indexReturnsPct.KMI30,
      indexValues,
      indexReturnsPct,
    });
  }

  return series;
}

export function computeMonthlyDividendSeries(dividends: DividendRecord[]): MonthlyDividendPoint[] {
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const map = new Map<
    string,
    { receivedNet: number; upcomingNet: number; symbols: Set<string> }
  >();

  for (const d of dividends) {
    if (d.status === 'PENDING_CONFIRMATION') continue;
    const dateStr = d.payoutDate || d.exDate || '2026-12-01';
    const monthKey = dateStr.slice(0, 7); // YYYY-MM
    const cur = map.get(monthKey) ?? {
      receivedNet: 0,
      upcomingNet: 0,
      symbols: new Set<string>(),
    };
    if (d.status === 'RECEIVED') {
      cur.receivedNet += d.netAmount;
    } else {
      cur.upcomingNet += d.netAmount;
    }
    cur.symbols.add(d.symbol);
    map.set(monthKey, cur);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, val]) => {
      const [yearStr, mStr] = monthKey.split('-');
      const mIdx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
      return {
        monthKey,
        label: `${monthNames[mIdx]} '${(yearStr || '26').slice(2)}`,
        receivedNet: Number(val.receivedNet.toFixed(2)),
        upcomingNet: Number(val.upcomingNet.toFixed(2)),
        symbols: Array.from(val.symbols),
      };
    });
}

export function isTakafulOrFlexiPlanName(fundName: string): boolean {
  const lower = fundName.toLowerCase();
  const looksLikeMutualUnitTrust =
    /\b(income fund|cash fund|stock fund|money market fund|pension fund|mutual fund|etf)\b/i.test(
      lower,
    );
  if (looksLikeMutualUnitTrust) return false;
  // Explicit unit-linked insurance / flexi bachat plans use actuarial NAVs unless linked manually to MUFAP
  if (
    /\b(flexi|bachat|silver|gold|platinum|endowment|unit[- ]?linked|insurance)\b/i.test(lower)
  ) {
    return true;
  }
  // Generic Takaful brand names (e.g. "Pak-Qatar Family Takaful") sync to MUFAP unit trusts automatically
  if (/\bpak[- ]?qatar\b/i.test(lower)) {
    return false;
  }
  return /\btakaful\b/i.test(lower);
}

export function matchMufapReferenceForAccount(
  fund: FundAccount,
  mufapNavs: MufapFundNav[],
): MufapFundNav | undefined {
  if (fund.manualNavLocked) {
    return undefined;
  }

  if (fund.mufapFundCode) {
    const codeTarget = fund.mufapFundCode.trim().toLowerCase();
    const byExplicitCode = mufapNavs.find((m) => m.fundCode.toLowerCase() === codeTarget);
    if (byExplicitCode) return byExplicitCode;
  }

  if (isTakafulOrFlexiPlanName(fund.fundName)) {
    return undefined;
  }

  const lower = fund.fundName.toLowerCase();
  const exact = mufapNavs.find((m) => m.fundName.toLowerCase() === lower);
  if (exact) return exact;

  if (fund.provider === 'PQFT') {
    if (lower.includes('pension') && lower.includes('equity')) {
      return mufapNavs.find((m) => m.fundCode === 'PQIPF_EQ');
    }
    if (lower.includes('pension')) {
      return mufapNavs.find((m) => m.fundCode === 'PQIPF_MM');
    }
    if (lower.includes('daily dividend')) {
      return mufapNavs.find((m) => m.fundCode === 'PQDDP');
    }
    if (lower.includes('stock') || lower.includes('equity')) {
      return mufapNavs.find((m) => m.fundCode === 'PKISF');
    }
    if (lower.includes('cash')) {
      return mufapNavs.find((m) => m.fundCode === 'PQICF');
    }
    if (
      lower.includes('income') ||
      lower.includes('pqiif') ||
      lower.includes('pak-qatar') ||
      lower.includes('pqft') ||
      lower.includes('family takaful')
    ) {
      return (
        mufapNavs.find((m) => m.fundCode === 'PQIIF') ??
        mufapNavs.find((m) => m.fundCode === 'PQICF')
      );
    }
  }
  if (fund.provider === 'MAHAANA') {
    if (lower.includes('equity') || fund.riskProfile === 'EQUITY_SHARIAH') {
      return mufapNavs.find((m) => m.fundCode === 'MAHAANA_VPS_EQ');
    }
    if (lower.includes('etf') || lower.includes('miietf')) {
      return mufapNavs.find((m) => m.fundCode === 'MIIETF');
    }
    if (lower.includes('save') || lower.includes('micf')) {
      return mufapNavs.find((m) => m.fundCode === 'MICF');
    }
    if (lower.includes('retirement') || lower.includes('pension') || lower.includes('vps') || lower.includes('money market')) {
      return mufapNavs.find((m) => m.fundCode === 'MAHAANA_VPS_MM');
    }
  }

  // Match exact fundCode or word-boundary token (when code length >= 3)
  const codeMatch = mufapNavs.find((m) => {
    const codeLower = m.fundCode.toLowerCase();
    if (!codeLower) return false;
    if (lower === codeLower) return true;
    if (codeLower.length < 3) return false;
    const escaped = codeLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
  if (codeMatch) return codeMatch;

  if (lower.includes('tahaffuz') || (lower.includes('meezan') && lower.includes('pension'))) {
    if (lower.includes('equity') || fund.riskProfile === 'EQUITY_SHARIAH') {
      return mufapNavs.find((m) => m.fundCode === 'MTPF_EQ');
    }
    return mufapNavs.find((m) => m.fundCode === 'MTPF_MM');
  }
  if (lower.includes('nbp') && lower.includes('pension')) {
    return mufapNavs.find((m) => m.fundCode === 'NBP_IPF_MM');
  }

  const keywords = normalizeFundKeywords(fund.fundName);
  let best: MufapFundNav | undefined;
  let bestScore = 0;
  for (const m of mufapNavs) {
    const target = m.fundName.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (target.includes(kw)) score += 1;
    }
    if (score >= 2 && score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

export function revalueFundsWithMufapNavs(
  funds: FundAccount[],
  mufapNavs: MufapFundNav[],
): {
  nextFunds: FundAccount[];
  updatedFunds: FundAccount[];
} {
  if (funds.length === 0 || mufapNavs.length === 0) {
    return { nextFunds: funds, updatedFunds: [] };
  }

  const updatedFunds: FundAccount[] = [];
  const nextFunds = funds.map((f) => {
    if (f.manualNavLocked) return f;
    if (!f.mufapFundCode && isTakafulOrFlexiPlanName(f.fundName)) return f;
    const matched = matchMufapReferenceForAccount(f, mufapNavs);
    if (!matched || matched.nav <= 0 || f.units <= 0) return f;

    // Protect manual custom unit scales from wildly mismatched automatic revaluation unless explicitly linked
    if (f.lastUpdatedSource === 'MANUAL' && !f.mufapFundCode && f.nav > 0) {
      const ratio = Math.max(matched.nav / f.nav, f.nav / matched.nav);
      if (ratio > 2.5) return f;
    }

    const nextNav = Number(matched.nav.toFixed(4));
    const nextValue = Number((f.units * nextNav).toFixed(2));
    const navChanged = Math.abs(f.nav - nextNav) > 0.0001;
    const valChanged = Math.abs(f.currentValue - nextValue) > 0.5;
    if (!navChanged && !valChanged && f.lastUpdatedSource === 'MUFAP_SYNC') {
      return f;
    }
    if (!navChanged && !valChanged) {
      return f;
    }

    const updated: FundAccount = {
      ...f,
      nav: nextNav,
      currentValue: nextValue,
      mufapFundCode: f.mufapFundCode || matched.fundCode,
      lastUpdatedSource: 'MUFAP_SYNC',
    };
    updatedFunds.push(updated);
    return updated;
  });

  return { nextFunds, updatedFunds };
}

export function detectPendingDividendsForHoldings(params: {
  holdings: PsxHolding[];
  dividends: DividendRecord[];
  announcements: DividendAnnouncement[];
  taxFilerStatus: TaxFilerStatus;
  ownerId: string;
  portfolioId: string;
  dismissedKeys?: Set<string>;
  generateId: (prefix: string) => string;
}): DividendRecord[] {
  const {
    holdings,
    dividends,
    announcements,
    taxFilerStatus,
    ownerId,
    portfolioId,
    dismissedKeys = new Set<string>(),
    generateId,
  } = params;

  const portfolioHoldings = filterPortfolioRecords(holdings, portfolioId);
  if (portfolioHoldings.length === 0 || announcements.length === 0) return [];

  const portfolioDividends = filterPortfolioRecords(dividends, portfolioId);
  const existingKeys = new Set(
    portfolioDividends.map((d) => `${d.symbol.toUpperCase()}:${d.exDate}`),
  );

  const announcementMap = new Map<string, DividendAnnouncement[]>();
  for (const ann of announcements) {
    if (ann.dps <= 0) continue;
    const sym = ann.symbol.trim().toUpperCase();
    const list = announcementMap.get(sym) ?? [];
    list.push(ann);
    announcementMap.set(sym, list);
  }

  const detected: DividendRecord[] = [];
  for (const holding of portfolioHoldings) {
    if (holding.shares <= 0) continue;
    const sym = holding.symbol.trim().toUpperCase();
    const anns = announcementMap.get(sym) ?? [];
    for (const ann of anns) {
      const dedupeKey = `${sym}:${ann.exDate}`;
      const dismissedKey = `${portfolioId}:${dedupeKey}`;
      if (existingKeys.has(dedupeKey) || dismissedKeys.has(dismissedKey)) continue;

      const tax = calculateDividendTax(ann.dps, holding.shares, taxFilerStatus);
      detected.push({
        id: generateId(`div_auto_${sym}`),
        ownerId,
        portfolioId,
        symbol: sym,
        exDate: ann.exDate,
        payoutDate: ann.payoutDate,
        dps: Number(ann.dps.toFixed(2)),
        sharesHeld: holding.shares,
        grossAmount: tax.grossAmount,
        whtRate: tax.whtRate,
        netAmount: tax.netAmount,
        status: 'PENDING_CONFIRMATION',
      });
      existingKeys.add(dedupeKey);
    }
  }

  return detected;
}

export function computeMutualFundLookThrough(
  funds: FundAccount[],
  mufapNavs: MufapFundNav[],
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): {
  combinedAssetMix: FundAssetSlice[];
  lookThroughStocks: LookThroughStockExposure[];
} {
  const totalFundsVal = funds.reduce((s, f) => s + f.currentValue, 0);
  const bucketTotals = new Map<FundAssetSlice['bucket'], { label: string; value: number }>();

  const defaultLabels: Record<FundAssetSlice['bucket'], string> = {
    SUKUK_GOV: 'GoP Ijarah Sukuk',
    ISLAMIC_BANK: 'Islamic Bank Placements',
    CORPORATE_SUKUK: 'Corporate & Energy Sukuk',
    SHARIAH_EQUITY: 'Shariah Equities (KMI-30)',
    CASH: 'Cash & Receivables',
  };

  const stockIndirectMap = new Map<string, number>();

  for (const fund of funds) {
    const ref = matchMufapReferenceForAccount(fund, mufapNavs);
    const alloc = ref?.assetAllocation ?? [
      {
        label: defaultLabels[fund.riskProfile === 'EQUITY_SHARIAH' ? 'SHARIAH_EQUITY' : 'SUKUK_GOV'],
        pct: 100,
        bucket: fund.riskProfile === 'EQUITY_SHARIAH' ? 'SHARIAH_EQUITY' : 'SUKUK_GOV',
      },
    ];

    for (const slice of alloc) {
      const val = (fund.currentValue * slice.pct) / 100;
      const cur = bucketTotals.get(slice.bucket) ?? {
        label: defaultLabels[slice.bucket],
        value: 0,
      };
      cur.value += val;
      bucketTotals.set(slice.bucket, cur);
    }

    // Add equity mutual fund look-through into KMI stocks
    if (ref?.topHoldings && fund.riskProfile === 'EQUITY_SHARIAH') {
      for (const th of ref.topHoldings) {
        if (!th.symbol) continue;
        const val = (fund.currentValue * th.pct) / 100;
        stockIndirectMap.set(th.symbol, (stockIndirectMap.get(th.symbol) ?? 0) + val);
      }
    }
  }

  const combinedAssetMix: FundAssetSlice[] = Array.from(bucketTotals.entries())
    .map(([bucket, v]) => ({
      bucket,
      label: v.label,
      pct: totalFundsVal > 0 ? Number(((v.value / totalFundsVal) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.pct - a.pct);

  const directMap = new Map<string, number>();
  for (const h of holdings) {
    const mv = h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice);
    directMap.set(h.symbol, (directMap.get(h.symbol) ?? 0) + mv);
  }

  const allSymbols = new Set([...directMap.keys(), ...stockIndirectMap.keys()]);
  const directTotal = Array.from(directMap.values()).reduce((a, b) => a + b, 0);
  const indirectTotal = Array.from(stockIndirectMap.values()).reduce((a, b) => a + b, 0);
  const combinedEquityPool = directTotal + indirectTotal;

  const lookThroughStocks: LookThroughStockExposure[] = Array.from(allSymbols)
    .map((symbol) => {
      const directValue = Number((directMap.get(symbol) ?? 0).toFixed(2));
      const fundIndirectValue = Number((stockIndirectMap.get(symbol) ?? 0).toFixed(2));
      const totalValue = Number((directValue + fundIndirectValue).toFixed(2));
      return {
        symbol,
        name: universeMap[symbol]?.name ?? symbol,
        directValue,
        fundIndirectValue,
        totalValue,
        combinedWeightPct:
          combinedEquityPool > 0 ? Number(((totalValue / combinedEquityPool) * 100).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => b.totalValue - a.totalValue);

  return { combinedAssetMix, lookThroughStocks };
}

export function filterPortfolioRecords<T extends { portfolioId?: string }>(
  items: T[],
  portfolioId: string,
  fallbackPortfolioId = 'default',
): T[] {
  return items.filter((item) => (item.portfolioId || fallbackPortfolioId) === portfolioId);
}

export interface ExecuteStockTradeParams {
  holdings: PsxHolding[];
  portfolioId: string;
  ownerId: string;
  symbol: string;
  side: TradeSide;
  shares: number;
  price: number;
  name?: string;
  sector?: string;
  shariahCategory?: string;
  isKmi30?: boolean;
  currentPrice?: number;
  source?: HoldingSource;
  tradeDate?: string;
  note?: string;
  generateId: (prefix: string) => string;
}

export type ExecuteStockTradeResult =
  | {
      ok: true;
      action: 'CREATED' | 'UPDATED' | 'DELETED';
      nextHoldings: PsxHolding[];
      holdingAffected?: PsxHolding;
      deletedHoldingId?: string;
      transaction: TradeTransaction;
    }
  | {
      ok: false;
      error: string;
    };

export function executeStockTrade(params: ExecuteStockTradeParams): ExecuteStockTradeResult {
  const cleanSymbol = params.symbol.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleanSymbol || cleanSymbol.length > 16) {
    return { ok: false, error: 'Please enter a valid PSX stock ticker.' };
  }
  const shares = Number(params.shares);
  const price = Number(params.price);
  if (!Number.isFinite(shares) || shares <= 0) {
    return { ok: false, error: 'Trade share quantity must be greater than 0.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: 'Execution price (PKR) must be greater than 0.' };
  }

  const existing = params.holdings.find(
    (h) =>
      (h.portfolioId || 'default') === params.portfolioId &&
      h.symbol.trim().toUpperCase() === cleanSymbol,
  );

  const tradeDate = params.tradeDate?.trim() || new Date().toISOString().slice(0, 10);
  const totalAmount = Number((shares * price).toFixed(2));
  const cleanNote = (params.note || '').trim().slice(0, 200);

  if (params.side === 'BUY') {
    if (existing) {
      const nextShares = Number((existing.shares + shares).toFixed(4));
      const weightedAvg = (existing.shares * existing.avgCost + shares * price) / nextShares;
      const updated: PsxHolding = {
        ...existing,
        portfolioId: existing.portfolioId || params.portfolioId,
        shares: nextShares,
        avgCost: Number(weightedAvg.toFixed(2)),
        currentPrice: params.currentPrice ?? existing.currentPrice ?? price,
        source: params.source ?? existing.source,
      };
      const nextHoldings = params.holdings.map((h) => (h.id === existing.id ? updated : h));
      return {
        ok: true,
        action: 'UPDATED',
        nextHoldings,
        holdingAffected: updated,
        transaction: {
          id: params.generateId(`trd_buy_${cleanSymbol}`),
          ownerId: params.ownerId,
          portfolioId: params.portfolioId,
          symbol: cleanSymbol,
          side: 'BUY',
          shares,
          price: Number(price.toFixed(2)),
          totalAmount,
          realizedPnl: 0,
          tradeDate,
          note: cleanNote,
        },
      };
    }

    const created: PsxHolding = {
      id: params.generateId(`hold_${cleanSymbol}`),
      ownerId: params.ownerId,
      portfolioId: params.portfolioId,
      symbol: cleanSymbol,
      name: (params.name || cleanSymbol).slice(0, 140),
      sector: (params.sector || 'PSX Equity').slice(0, 80),
      shariahCategory: (params.shariahCategory || 'Other Shariah').slice(0, 80),
      shares,
      avgCost: Number(price.toFixed(2)),
      currentPrice: params.currentPrice ?? price,
      isKmi30: Boolean(params.isKmi30),
      source: params.source ?? 'MANUAL',
    };
    return {
      ok: true,
      action: 'CREATED',
      nextHoldings: [...params.holdings, created],
      holdingAffected: created,
      transaction: {
        id: params.generateId(`trd_buy_${cleanSymbol}`),
        ownerId: params.ownerId,
        portfolioId: params.portfolioId,
        symbol: cleanSymbol,
        side: 'BUY',
        shares,
        price: Number(price.toFixed(2)),
        totalAmount,
        realizedPnl: 0,
        tradeDate,
        note: cleanNote,
      },
    };
  }

  // SELL
  if (!existing) {
    return {
      ok: false,
      error: `You do not hold ${cleanSymbol} in this portfolio.`,
    };
  }
  if (shares > existing.shares + 1e-6) {
    return {
      ok: false,
      error: `Cannot sell ${shares.toLocaleString()} shares of ${cleanSymbol}; only ${existing.shares.toLocaleString()} held.`,
    };
  }

  const realizedPnl = Number(((price - existing.avgCost) * shares).toFixed(2));
  const remainingShares = Number((existing.shares - shares).toFixed(4));

  if (remainingShares <= 0.0001) {
    return {
      ok: true,
      action: 'DELETED',
      nextHoldings: params.holdings.filter((h) => h.id !== existing.id),
      deletedHoldingId: existing.id,
      transaction: {
        id: params.generateId(`trd_sell_${cleanSymbol}`),
        ownerId: params.ownerId,
        portfolioId: params.portfolioId,
        symbol: cleanSymbol,
        side: 'SELL',
        shares,
        price: Number(price.toFixed(2)),
        totalAmount,
        realizedPnl,
        tradeDate,
        note: cleanNote,
      },
    };
  }

  const updated: PsxHolding = {
    ...existing,
    portfolioId: existing.portfolioId || params.portfolioId,
    shares: remainingShares,
    currentPrice: params.currentPrice ?? existing.currentPrice ?? price,
  };
  return {
    ok: true,
    action: 'UPDATED',
    nextHoldings: params.holdings.map((h) => (h.id === existing.id ? updated : h)),
    holdingAffected: updated,
    transaction: {
      id: params.generateId(`trd_sell_${cleanSymbol}`),
      ownerId: params.ownerId,
      portfolioId: params.portfolioId,
      symbol: cleanSymbol,
      side: 'SELL',
      shares,
      price: Number(price.toFixed(2)),
      totalAmount,
      realizedPnl,
      tradeDate,
      note: cleanNote,
    },
  };
}

export interface PortfolioOverviewMetric {
  portfolio: PortfolioAccount;
  strategyType: PortfolioStrategyType;
  stockCount: number;
  fundCount: number;
  psxValue: number;
  fundsValue: number;
  freeCash: number;
  totalValue: number;
  totalValueWithCash: number;
}

export function summarizeAllPortfolios(
  portfolios: PortfolioAccount[],
  holdings: PsxHolding[],
  funds: FundAccount[],
  universeMap: Record<string, Kmi30Stock>,
): PortfolioOverviewMetric[] {
  return portfolios.map((portfolio) => {
    const pHoldings = filterPortfolioRecords(holdings, portfolio.id);
    const pFunds = filterPortfolioRecords(funds, portfolio.id);
    const psxValue = pHoldings.reduce(
      (sum, h) => sum + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
      0,
    );
    const fundsValue = pFunds.reduce((sum, f) => sum + f.currentValue, 0);
    const freeCash = Math.max(0, Number(portfolio.freeCash ?? 0) || 0);
    const totalValue = Number((psxValue + fundsValue).toFixed(2));
    return {
      portfolio,
      strategyType: portfolio.strategyType ?? 'LONG_TERM',
      stockCount: new Set(pHoldings.map((h) => h.symbol)).size,
      fundCount: pFunds.length,
      psxValue: Number(psxValue.toFixed(2)),
      fundsValue: Number(fundsValue.toFixed(2)),
      freeCash: Number(freeCash.toFixed(2)),
      totalValue,
      totalValueWithCash: Number((totalValue + freeCash).toFixed(2)),
    };
  });
}

export interface ConsolidatedPortfolioTotals {
  totalWealthAllPortfolios: number;
  totalInvestedAssets: number;
  totalPsxValue: number;
  totalFundsValue: number;
  totalFreeCashAllPortfolios: number;
  byStrategy: Record<
    PortfolioStrategyType,
    { count: number; totalWealth: number; freeCash: number }
  >;
}

export function computeConsolidatedPortfolioTotals(
  metrics: PortfolioOverviewMetric[],
): ConsolidatedPortfolioTotals {
  const byStrategy: ConsolidatedPortfolioTotals['byStrategy'] = {
    LONG_TERM: { count: 0, totalWealth: 0, freeCash: 0 },
    TRADING_SWING: { count: 0, totalWealth: 0, freeCash: 0 },
    DIVIDEND_INCOME: { count: 0, totalWealth: 0, freeCash: 0 },
    RETIREMENT: { count: 0, totalWealth: 0, freeCash: 0 },
  };

  let totalPsxValue = 0;
  let totalFundsValue = 0;
  let totalFreeCashAllPortfolios = 0;

  for (const m of metrics) {
    totalPsxValue += m.psxValue;
    totalFundsValue += m.fundsValue;
    totalFreeCashAllPortfolios += m.freeCash;
    const st = m.strategyType;
    byStrategy[st].count += 1;
    byStrategy[st].totalWealth += m.totalValueWithCash;
    byStrategy[st].freeCash += m.freeCash;
  }

  const totalInvestedAssets = Number((totalPsxValue + totalFundsValue).toFixed(2));
  const totalWealthAllPortfolios = Number(
    (totalInvestedAssets + totalFreeCashAllPortfolios).toFixed(2),
  );

  return {
    totalWealthAllPortfolios,
    totalInvestedAssets,
    totalPsxValue: Number(totalPsxValue.toFixed(2)),
    totalFundsValue: Number(totalFundsValue.toFixed(2)),
    totalFreeCashAllPortfolios: Number(totalFreeCashAllPortfolios.toFixed(2)),
    byStrategy,
  };
}

export function computeCapitalDeploymentPlan(params: {
  holdings: PsxHolding[];
  funds: FundAccount[];
  universeMap: Record<string, Kmi30Stock>;
  portfolioFreeCash: number;
  newMoneyPkr: number;
  strategy: RebalanceStrategy;
  customWeights?: Record<string, number>;
  buyOnly?: boolean;
  allocationMode?: CapitalAllocationMode;
  emergencyTargetPct?: number;
  cashCushionTargetPct?: number;
}): CapitalDeploymentPlan {
  const {
    holdings,
    funds,
    universeMap,
    portfolioFreeCash,
    newMoneyPkr,
    strategy,
    customWeights = {},
    buyOnly = true,
    allocationMode = 'SMART_ANALYSIS',
    emergencyTargetPct = 22,
    cashCushionTargetPct = 10,
  } = params;

  const safeNewMoney = Math.max(0, Number.isFinite(newMoneyPkr) ? newMoneyPkr : 0);
  const safeFreeCash = Math.max(0, Number.isFinite(portfolioFreeCash) ? portfolioFreeCash : 0);

  const equityVal = holdings.reduce(
    (sum, h) => sum + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
    0,
  );
  const allFundsVal = funds.reduce((sum, f) => sum + f.currentValue, 0);
  // Liquid Low-Risk Shariah mutual funds (exclude locked retirement VPS accounts) form Emergency Fund
  const currentLiquidEmergencyPkr = funds
    .filter((f) => f.accountType === 'MUTUAL_FUND' && f.riskProfile === 'LOW_RISK_SHARIAH')
    .reduce((sum, f) => sum + f.currentValue, 0);

  const totalPortfolioWealthBefore = Number((equityVal + allFundsVal + safeFreeCash).toFixed(2));
  const totalPortfolioWealthAfter = Number((totalPortfolioWealthBefore + safeNewMoney).toFixed(2));

  const safeEmergencyPct = Math.max(5, Math.min(50, emergencyTargetPct));
  const safeCashPct = Math.max(2, Math.min(35, cashCushionTargetPct));

  const recommendedEmergencyTargetPkr = Number(
    Math.max(500000, totalPortfolioWealthAfter * (safeEmergencyPct / 100)).toFixed(0),
  );
  const emergencyShortfallPkr = Math.max(
    0,
    Number((recommendedEmergencyTargetPkr - currentLiquidEmergencyPkr).toFixed(2)),
  );

  const recommendedCashCushionPkr = Number(
    Math.max(50000, (equityVal + safeFreeCash + safeNewMoney) * (safeCashPct / 100)).toFixed(0),
  );
  const cashShortfallPkr = Math.max(
    0,
    Number((recommendedCashCushionPkr - safeFreeCash).toFixed(2)),
  );

  let emergencyFundAddPkr = 0;
  let plannedCashReserveAddPkr = 0;
  let emergencyReason = '';
  let cashReason = '';

  if (allocationMode === 'SMART_ANALYSIS' && safeNewMoney > 0) {
    if (emergencyShortfallPkr > 0) {
      // Allocate up to 25% of new deposit toward liquid emergency shortfall
      const maxEmergencyShare = Math.round(safeNewMoney * 0.25);
      emergencyFundAddPkr = Math.min(emergencyShortfallPkr, maxEmergencyShare);
      emergencyReason = `Emergency fund is ${formatPkr(emergencyShortfallPkr)} below your ${safeEmergencyPct}% liquidity target — direct ${formatPkr(emergencyFundAddPkr)} to Low-Risk Shariah Emergency Funds.`;
    } else {
      emergencyReason = `Emergency fund (${formatPkr(currentLiquidEmergencyPkr)}) already meets your ${safeEmergencyPct}% target (${formatPkr(recommendedEmergencyTargetPkr)}).`;
    }

    const remainingAfterEmergency = Math.max(0, safeNewMoney - emergencyFundAddPkr);
    if (cashShortfallPkr > 0) {
      // Reserve up to 15% of new deposit toward liquid cash dry powder
      const maxCashShare = Math.round(safeNewMoney * 0.15);
      plannedCashReserveAddPkr = Math.min(cashShortfallPkr, maxCashShare, remainingAfterEmergency);
      cashReason = `Free cash (${formatPkr(safeFreeCash)}) is below ${safeCashPct}% dip-buying cushion (${formatPkr(recommendedCashCushionPkr)}) — retain ${formatPkr(plannedCashReserveAddPkr)} as cash.`;
    } else {
      cashReason = `Free cash (${formatPkr(safeFreeCash)}) already exceeds ${safeCashPct}% cushion target; only whole-share rounding stays in cash.`;
    }
  } else if (safeNewMoney > 0) {
    emergencyReason = '100% Equity mode selected — all new funds directed into PSX shares.';
    cashReason = 'Only unallocated fractional share rounding stays in free cash.';
  } else {
    emergencyReason =
      emergencyShortfallPkr > 0
        ? `Shortfall of ${formatPkr(emergencyShortfallPkr)} below ${safeEmergencyPct}% liquid emergency target.`
        : `Liquid emergency reserve meets ${safeEmergencyPct}% target.`;
    cashReason =
      cashShortfallPkr > 0
        ? `Cash cushion is ${formatPkr(cashShortfallPkr)} below ${safeCashPct}% recommended dry powder.`
        : `Free cash meets ${safeCashPct}% portfolio cushion target.`;
  }

  const targetEquityDeployPkr = Number(
    Math.max(0, safeNewMoney - emergencyFundAddPkr - plannedCashReserveAddPkr).toFixed(2),
  );

  const rebalancePlan = computeRebalancePlan({
    holdings,
    universeMap,
    strategy,
    customWeights,
    additionalCashPkr: targetEquityDeployPkr,
    buyOnly,
  });

  const actualEquityInvestedPkr =
    safeNewMoney > 0 && holdings.length > 0
      ? buyOnly
        ? rebalancePlan.totalBuyPkr
        : Math.max(0, Number((rebalancePlan.totalBuyPkr - rebalancePlan.totalTrimPkr).toFixed(2)))
      : 0;

  const roundingResidualCashPkr =
    safeNewMoney > 0
      ? Number(Math.max(0, targetEquityDeployPkr - actualEquityInvestedPkr).toFixed(2))
      : 0;

  const totalCashReserveAddPkr = Number(
    (plannedCashReserveAddPkr + roundingResidualCashPkr).toFixed(2),
  );

  const pctOf = (part: number) =>
    safeNewMoney > 0 ? Number(((part / safeNewMoney) * 100).toFixed(1)) : 0;

  return {
    newMoneyPkr: safeNewMoney,
    allocationMode,
    totalPortfolioWealthBefore,
    totalPortfolioWealthAfter,
    currentLiquidEmergencyPkr: Number(currentLiquidEmergencyPkr.toFixed(2)),
    recommendedEmergencyTargetPkr,
    emergencyShortfallPkr,
    emergencyFundAddPkr: Number(emergencyFundAddPkr.toFixed(2)),
    emergencyFundAddPct: pctOf(emergencyFundAddPkr),
    emergencyReason,
    currentFreeCashPkr: Number(safeFreeCash.toFixed(2)),
    recommendedCashCushionPkr,
    cashShortfallPkr,
    plannedCashReserveAddPkr: Number(plannedCashReserveAddPkr.toFixed(2)),
    roundingResidualCashPkr,
    totalCashReserveAddPkr,
    cashReserveAddPct: pctOf(totalCashReserveAddPkr),
    cashReason,
    targetEquityDeployPkr,
    actualEquityInvestedPkr: Number(actualEquityInvestedPkr.toFixed(2)),
    equityDeployPct: pctOf(actualEquityInvestedPkr),
    rebalancePlan,
  };
}

export function computeFundTaxYearProjections(
  fund: FundAccount,
  mufapNavs: MufapFundNav[],
  customAnnualReturnPct?: number,
  referenceDateIso?: string,
  horizonYears = 5,
): FundTaxProjectionSummary {
  const refIso = (referenceDateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const purchaseDate = (fund.purchaseDate || '2026-01-01').slice(0, 10);
  const refMs = Date.parse(`${refIso}T00:00:00Z`);
  const purMs = Date.parse(`${purchaseDate}T00:00:00Z`);
  const daysHeld =
    Number.isFinite(refMs) && Number.isFinite(purMs) && refMs >= purMs
      ? Math.max(1, Math.round((refMs - purMs) / 86_400_000))
      : 1;

  const matched = matchMufapReferenceForAccount(fund, mufapNavs);
  const defaultByRisk =
    fund.riskProfile === 'EQUITY_SHARIAH'
      ? 23.0
      : fund.riskProfile === 'BALANCED_SHARIAH'
        ? 18.5
        : 15.5;

  let annualReturnRatePct = defaultByRisk;
  if (
    customAnnualReturnPct !== undefined &&
    Number.isFinite(customAnnualReturnPct) &&
    customAnnualReturnPct >= -50 &&
    customAnnualReturnPct <= 100
  ) {
    annualReturnRatePct = customAnnualReturnPct;
  } else if (matched?.oneYearReturnPct && Number.isFinite(matched.oneYearReturnPct)) {
    annualReturnRatePct = matched.oneYearReturnPct;
  } else if (matched?.ytdReturnPct && Number.isFinite(matched.ytdReturnPct) && matched.ytdReturnPct > 0) {
    annualReturnRatePct = matched.ytdReturnPct;
  } else if (fund.investedAmount > 0 && fund.currentValue > 0 && daysHeld >= 30) {
    const ratio = fund.currentValue / fund.investedAmount;
    const annualized = (Math.pow(ratio, 365 / daysHeld) - 1) * 100;
    if (Number.isFinite(annualized) && annualized > 0 && annualized <= 55) {
      annualReturnRatePct = Number(annualized.toFixed(2));
    }
  }

  const refDateObj = Number.isFinite(refMs) ? new Date(refMs) : new Date();
  const refYear = refDateObj.getUTCFullYear();
  const refMonth = refDateObj.getUTCMonth() + 1; // 1-12
  // Pakistan fiscal year closes June 30; tax returns filed July onwards
  const firstTaxCloseYear = refMonth > 6 ? refYear + 1 : refYear;

  const r = annualReturnRatePct / 100;
  const milestones: FundTaxYearMilestone[] = [];
  let prevProjectedValue = fund.currentValue;

  for (let i = 0; i < Math.max(1, Math.min(10, horizonYears)); i++) {
    const fyYear = firstTaxCloseYear + i;
    const juneDate = `${fyYear}-06-30`;
    const julyReturnDate = `${fyYear}-07-01`;
    const targetMs = Date.parse(`${juneDate}T00:00:00Z`);
    const yearsFromNow = Number(
      Math.max(0.05, (targetMs - refMs) / (365.25 * 86_400_000)).toFixed(2),
    );
    const growthFactor = Math.pow(Math.max(0.1, 1 + r), yearsFromNow);
    const projectedValue = Number((fund.currentValue * growthFactor).toFixed(2));
    const projectedProfitSincePurchase = Number(
      (projectedValue - fund.investedAmount).toFixed(2),
    );
    const projectedAnnualGain = Number((projectedValue - prevProjectedValue).toFixed(2));
    prevProjectedValue = projectedValue;

    const projectedUnits =
      fund.nav > 0 ? Number((projectedValue / (fund.nav * growthFactor)).toFixed(4)) : fund.units;

    milestones.push({
      taxYearLabel: `FY${fyYear} (Jun/Jul ${fyYear})`,
      juneDate,
      julyReturnDate,
      yearsFromNow,
      projectedValue,
      projectedProfitSincePurchase,
      projectedAnnualGain,
      projectedUnits,
    });
  }

  const unrealizedProfit = Number((fund.currentValue - fund.investedAmount).toFixed(2));
  const unrealizedProfitPct =
    fund.investedAmount > 0 ? Number(((unrealizedProfit / fund.investedAmount) * 100).toFixed(2)) : 0;

  return {
    purchaseDate,
    daysHeld,
    annualReturnRatePct: Number(annualReturnRatePct.toFixed(2)),
    investedAmount: Number(fund.investedAmount.toFixed(2)),
    currentValue: Number(fund.currentValue.toFixed(2)),
    unrealizedProfit,
    unrealizedProfitPct,
    milestones,
  };
}

export function computeDayPnlForHoldings(
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): {
  marketValue: number;
  costBasis: number;
  totalPnl: number;
  totalPnlPct: number;
  dayPnl: number;
  dayPnlPct: number;
} {
  let marketValue = 0;
  let costBasis = 0;
  let dayPnl = 0;

  for (const h of holdings) {
    const q = universeMap[h.symbol];
    const livePrice = q?.price ?? h.currentPrice;
    const mv = h.shares * livePrice;
    marketValue += mv;
    costBasis += h.shares * h.avgCost;

    if (q) {
      const changePerShare =
        Math.abs(q.change) > 0
          ? q.change
          : livePrice - livePrice / (1 + (q.changePct || 0) / 100);
      dayPnl += h.shares * changePerShare;
    }
  }

  const totalPnl = marketValue - costBasis;
  const totalPnlPct = costBasis > 0 ? (totalPnl / costBasis) * 100 : 0;
  const prevMarketValue = marketValue - dayPnl;
  const dayPnlPct = prevMarketValue > 0 ? (dayPnl / prevMarketValue) * 100 : 0;

  return {
    marketValue: Number(marketValue.toFixed(2)),
    costBasis: Number(costBasis.toFixed(2)),
    totalPnl: Number(totalPnl.toFixed(2)),
    totalPnlPct: Number(totalPnlPct.toFixed(2)),
    dayPnl: Number(dayPnl.toFixed(2)),
    dayPnlPct: Number(dayPnlPct.toFixed(2)),
  };
}

const SUNBURST_COLORS = [
  '#047857',
  '#0d9488',
  '#0369a1',
  '#4f46e5',
  '#d97706',
  '#0e7490',
  '#be123c',
  '#475569',
];

export function computeDashboardSunburstData(
  holdings: PsxHolding[],
  universeMap: Record<string, Kmi30Stock>,
): SunburstSectorNode[] {
  const bySec = new Map<
    string,
    {
      value: number;
      weightedChangeSum: number;
      stocks: SunburstSectorNode['stocks'];
    }
  >();
  let totalValue = 0;

  for (const h of holdings) {
    const q = universeMap[h.symbol];
    const livePrice = q?.price ?? h.currentPrice;
    const value = h.shares * livePrice;
    const cost = h.shares * h.avgCost;
    const pnlPct = cost > 0 ? ((value - cost) / cost) * 100 : 0;
    const changePct = q?.changePct ?? 0;
    const sector = q?.shariahCategory || h.shariahCategory || 'Other Shariah';
    totalValue += value;

    const bucket = bySec.get(sector) ?? {
      value: 0,
      weightedChangeSum: 0,
      stocks: [],
    };
    bucket.value += value;
    bucket.weightedChangeSum += value * changePct;
    bucket.stocks.push({
      symbol: h.symbol,
      name: q?.name || h.name,
      value: Number(value.toFixed(2)),
      weightPct: 0,
      changePct: Number(changePct.toFixed(2)),
      pnlPct: Number(pnlPct.toFixed(2)),
    });
    bySec.set(sector, bucket);
  }

  return Array.from(bySec.entries())
    .map(([sector, data], idx) => ({
      sector,
      value: Number(data.value.toFixed(2)),
      weightPct: totalValue > 0 ? Number(((data.value / totalValue) * 100).toFixed(2)) : 0,
      changePct: data.value > 0 ? Number((data.weightedChangeSum / data.value).toFixed(2)) : 0,
      color: SUNBURST_COLORS[idx % SUNBURST_COLORS.length],
      stocks: data.stocks
        .map((st) => ({
          ...st,
          weightPct: totalValue > 0 ? Number(((st.value / totalValue) * 100).toFixed(2)) : 0,
        }))
        .sort((a, b) => b.value - a.value),
    }))
    .sort((a, b) => b.value - a.value);
}

export function resolvePersonalAssetValue(
  asset: PersonalAsset,
  goldTola24kPkr?: number,
  silverTolaPkr?: number,
): number {
  if (asset.autoSyncMarket && asset.category === 'GOLD_SILVER' && asset.quantity > 0) {
    const unitLower = (asset.unitLabel || '').toLowerCase();
    const isSilver = asset.name.toLowerCase().includes('silver');
    const tolaRate = isSilver ? silverTolaPkr : goldTola24kPkr;
    if (tolaRate && tolaRate > 0) {
      const purityScale = asset.name.includes('22K')
        ? 22 / 24
        : asset.name.includes('21K')
          ? 21 / 24
          : asset.name.includes('18K')
            ? 18 / 24
            : 1;
      if (unitLower.includes('gram') || unitLower === 'g') {
        return Number((asset.quantity * ((tolaRate / 11.6638) * purityScale)).toFixed(2));
      }
      return Number((asset.quantity * (tolaRate * purityScale)).toFixed(2));
    }
  }
  const directVal = Number(asset.currentValue);
  if (Number.isFinite(directVal) && directVal > 0) return Number(directVal.toFixed(2));
  return Number(Math.max(0, (Number(asset.quantity) || 0) * (Number(asset.unitPricePkr) || 0)).toFixed(2));
}

export function computeFullNetWorthSummary(params: {
  allHoldings: PsxHolding[];
  allFunds: FundAccount[];
  allPortfolios: PortfolioAccount[];
  universeMap: Record<string, Kmi30Stock>;
  loans: LoanRecord[];
  wealthSettings: WealthSettings;
  personalAssets?: PersonalAsset[];
  goldTola24kPkr?: number;
  silverTolaPkr?: number;
}): FullNetWorthSummary {
  const {
    allHoldings,
    allFunds,
    allPortfolios,
    universeMap,
    loans,
    wealthSettings,
    personalAssets = [],
    goldTola24kPkr,
    silverTolaPkr,
  } = params;

  const psxTotalAllPortfolios = allHoldings.reduce(
    (s, h) => s + h.shares * (universeMap[h.symbol]?.price ?? h.currentPrice),
    0,
  );

  const retirementVpsTotal = allFunds
    .filter((f) => f.accountType === 'RETIREMENT_VPS')
    .reduce((s, f) => s + f.currentValue, 0);

  const liquidEmergencyFunds = allFunds
    .filter((f) => f.accountType === 'MUTUAL_FUND' && f.riskProfile === 'LOW_RISK_SHARIAH')
    .reduce((s, f) => s + f.currentValue, 0);

  const mutualFundsNonRetirement = allFunds
    .filter((f) => f.accountType === 'MUTUAL_FUND')
    .reduce((s, f) => s + f.currentValue, 0);

  const freeCashAllPortfolios = allPortfolios.reduce(
    (s, p) => s + Math.max(0, Number(p.freeCash ?? 0) || 0),
    0,
  );

  let goldSilverTotal = 0;
  let bankCashTotal = 0;
  let nationalSavingsPrizeBondsTotal = 0;
  let realEstateOtherTotal = 0;

  for (const asset of personalAssets) {
    const val = resolvePersonalAssetValue(asset, goldTola24kPkr, silverTolaPkr);
    if (asset.category === 'GOLD_SILVER') {
      goldSilverTotal += val;
    } else if (asset.category === 'BANK_CASH') {
      bankCashTotal += val;
    } else if (asset.category === 'NATIONAL_SAVINGS' || asset.category === 'PRIZE_BONDS') {
      nationalSavingsPrizeBondsTotal += val;
    } else {
      realEstateOtherTotal += val;
    }
  }
  const personalAssetsTotal =
    goldSilverTotal + bankCashTotal + nationalSavingsPrizeBondsTotal + realEstateOtherTotal;

  const manualEmergencyCash = Math.max(0, Number(wealthSettings.emergencyFundManual) || 0);
  const manualRetirementTotal = Math.max(0, Number(wealthSettings.retirementFundManual) || 0);

  const loansGivenActive = loans
    .filter((l) => l.direction === 'GIVEN' && l.status === 'ACTIVE')
    .reduce((s, l) => s + Math.max(0, Number(l.remainingAmount) || 0), 0);

  const loansBorrowedActive = loans
    .filter((l) => l.direction === 'BORROWED' && l.status === 'ACTIVE')
    .reduce((s, l) => s + Math.max(0, Number(l.remainingAmount) || 0), 0);

  const totalEmergencyReserve = liquidEmergencyFunds + manualEmergencyCash + bankCashTotal;
  const totalRetirementWealth = retirementVpsTotal + manualRetirementTotal;
  const grossAssets =
    psxTotalAllPortfolios +
    mutualFundsNonRetirement +
    retirementVpsTotal +
    manualEmergencyCash +
    manualRetirementTotal +
    freeCashAllPortfolios +
    personalAssetsTotal +
    loansGivenActive;
  const totalLiabilities = loansBorrowedActive;
  const netWorth = grossAssets - totalLiabilities;

  return {
    psxTotalAllPortfolios: Number(psxTotalAllPortfolios.toFixed(2)),
    mutualFundsNonRetirement: Number(mutualFundsNonRetirement.toFixed(2)),
    retirementVpsTotal: Number(retirementVpsTotal.toFixed(2)),
    manualRetirementTotal: Number(manualRetirementTotal.toFixed(2)),
    totalRetirementWealth: Number(totalRetirementWealth.toFixed(2)),
    liquidEmergencyFunds: Number(liquidEmergencyFunds.toFixed(2)),
    manualEmergencyCash: Number(manualEmergencyCash.toFixed(2)),
    totalEmergencyReserve: Number(totalEmergencyReserve.toFixed(2)),
    freeCashAllPortfolios: Number(freeCashAllPortfolios.toFixed(2)),
    goldSilverTotal: Number(goldSilverTotal.toFixed(2)),
    bankCashTotal: Number(bankCashTotal.toFixed(2)),
    nationalSavingsPrizeBondsTotal: Number(nationalSavingsPrizeBondsTotal.toFixed(2)),
    realEstateOtherTotal: Number(realEstateOtherTotal.toFixed(2)),
    personalAssetsTotal: Number(personalAssetsTotal.toFixed(2)),
    loansGivenActive: Number(loansGivenActive.toFixed(2)),
    loansBorrowedActive: Number(loansBorrowedActive.toFixed(2)),
    grossAssets: Number(grossAssets.toFixed(2)),
    totalLiabilities: Number(totalLiabilities.toFixed(2)),
    netWorth: Number(netWorth.toFixed(2)),
  };
}

export function computeFireProjection(params: {
  currentCorpus: number;
  monthlyExpenses: number;
  monthlyContribution: number;
  annualReturnPct: number;
  inflationPct: number;
  safeWithdrawalPct: number;
  currentAge: number;
}): FireProjectionResult {
  const safeCurrent = Math.max(0, params.currentCorpus);
  const safeMonthlyExp = Math.max(1000, params.monthlyExpenses);
  const safeMonthlyContrib = Math.max(0, params.monthlyContribution);
  const swr = Math.max(2, Math.min(8, params.safeWithdrawalPct || 4)) / 100;
  const annualReturn = Math.max(-20, Math.min(50, params.annualReturnPct)) / 100;
  const inflation = Math.max(0, Math.min(35, params.inflationPct)) / 100;

  const annualExpenses = safeMonthlyExp * 12;
  const fireNumber = Number((annualExpenses / swr).toFixed(0));
  const leanFireNumber = Number((fireNumber * 0.75).toFixed(0));
  const fatFireNumber = Number((fireNumber * 1.5).toFixed(0));

  const monthlyPassiveIncomeAtFire = Number(((fireNumber * swr) / 12).toFixed(0));
  const progressPct = fireNumber > 0 ? Math.min(100, Number(((safeCurrent / fireNumber) * 100).toFixed(1))) : 0;

  let balance = safeCurrent;
  let totalContributions = safeCurrent;
  let yearsToFire: number | null = safeCurrent >= fireNumber ? 0 : null;
  const rows: FireProjectionRow[] = [];

  for (let yr = 0; yr <= 35; yr++) {
    const inflFactor = Math.pow(1 + inflation, yr);
    const realValue = Number((balance / inflFactor).toFixed(0));
    rows.push({
      year: yr,
      age: params.currentAge + yr,
      portfolioValue: Number(balance.toFixed(0)),
      realValue,
      totalContributions: Number(totalContributions.toFixed(0)),
    });
    if (yearsToFire === null && realValue >= fireNumber) {
      yearsToFire = yr;
    }
    // Step 12 months
    const monthlyR = Math.pow(1 + annualReturn, 1 / 12) - 1;
    for (let m = 0; m < 12; m++) {
      balance = balance * (1 + monthlyR) + safeMonthlyContrib;
      totalContributions += safeMonthlyContrib;
    }
  }

  return {
    fireNumber,
    leanFireNumber,
    fatFireNumber,
    yearsToFire,
    fireAge: yearsToFire !== null ? params.currentAge + yearsToFire : null,
    progressPct,
    monthlyPassiveIncomeAtFire,
    rows,
  };
}

export function computeRetirementProjection(params: {
  currentRetirementBalance: number;
  monthlyContribution: number;
  currentAge: number;
  retirementAge: number;
  annualReturnPct: number;
  inflationPct: number;
  safeWithdrawalPct?: number;
}): RetirementProjectionResult {
  const years = Math.max(1, Math.min(50, Math.round(params.retirementAge - params.currentAge)));
  const r = Math.max(-10, Math.min(50, params.annualReturnPct)) / 100;
  const inf = Math.max(0, Math.min(35, params.inflationPct)) / 100;
  const swr = Math.max(2, Math.min(8, params.safeWithdrawalPct ?? 4)) / 100;
  const startBal = Math.max(0, params.currentRetirementBalance);
  const monthlyContrib = Math.max(0, params.monthlyContribution);

  let balance = startBal;
  let totalContributed = startBal;
  const yearlyRows: RetirementProjectionResult['yearlyRows'] = [];

  for (let y = 0; y <= years; y++) {
    const realBalance = Number((balance / Math.pow(1 + inf, y)).toFixed(0));
    yearlyRows.push({
      year: y,
      age: params.currentAge + y,
      balance: Number(balance.toFixed(0)),
      realBalance,
    });
    if (y < years) {
      const mRate = Math.pow(1 + r, 1 / 12) - 1;
      for (let m = 0; m < 12; m++) {
        balance = balance * (1 + mRate) + monthlyContrib;
        totalContributed += monthlyContrib;
      }
    }
  }

  const last = yearlyRows[yearlyRows.length - 1];
  const projectedNominalCorpus = last?.balance ?? startBal;
  const projectedInflationAdjustedCorpus = last?.realBalance ?? startBal;
  const totalInvestmentGrowth = Math.max(0, Number((projectedNominalCorpus - totalContributed).toFixed(0)));
  const estimatedMonthlyPension = Number(((projectedInflationAdjustedCorpus * swr) / 12).toFixed(0));

  return {
    yearsToRetirement: years,
    projectedNominalCorpus,
    projectedInflationAdjustedCorpus,
    totalContributed: Number(totalContributed.toFixed(0)),
    totalInvestmentGrowth,
    estimatedMonthlyPension,
    yearlyRows,
  };
}

export function computeSalaryInvestmentPlan(params: {
  monthlySalary: number;
  essentialsPct?: number;
  emergencyPct?: number;
  psxEquitiesPct?: number;
  retirementVpsPct?: number;
  sadaqahOrGoalsPct?: number;
  expectedAnnualReturnPct?: number;
}): SalaryInvestmentPlan {
  const sal = Math.max(0, params.monthlySalary);
  const essentialsPct = Math.max(0, params.essentialsPct ?? 50);
  const emergencyPct = Math.max(0, params.emergencyPct ?? 10);
  const psxEquitiesPct = Math.max(0, params.psxEquitiesPct ?? 20);
  const retirementVpsPct = Math.max(0, params.retirementVpsPct ?? 12);
  const sadaqahOrGoalsPct = Math.max(0, params.sadaqahOrGoalsPct ?? 8);
  const totalPct = Math.max(
    1,
    essentialsPct + emergencyPct + psxEquitiesPct + retirementVpsPct + sadaqahOrGoalsPct,
  );

  const norm = (p: number) => (p / totalPct) * 100;
  const nEss = norm(essentialsPct);
  const nEmerg = norm(emergencyPct);
  const nPsx = norm(psxEquitiesPct);
  const nRet = norm(retirementVpsPct);
  const nSad = norm(sadaqahOrGoalsPct);

  const amountOf = (p: number) => Number(((sal * p) / 100).toFixed(0));
  const essentialsAmount = amountOf(nEss);
  const emergencyContribution = amountOf(nEmerg);
  const psxEquitiesContribution = amountOf(nPsx);
  const retirementVpsContribution = amountOf(nRet);
  const sadaqahOrGoalsContribution = amountOf(nSad);

  const totalMonthlyInvested = emergencyContribution + psxEquitiesContribution + retirementVpsContribution;
  const savingsRatePct = sal > 0 ? Number(((totalMonthlyInvested / sal) * 100).toFixed(1)) : 0;

  const annualR = Math.max(0, (params.expectedAnnualReturnPct ?? 18) / 100);
  const monthlyR = Math.pow(1 + annualR, 1 / 12) - 1;
  const fv = (yrs: number) => {
    const months = yrs * 12;
    if (monthlyR <= 0) return totalMonthlyInvested * months;
    return Number((totalMonthlyInvested * ((Math.pow(1 + monthlyR, months) - 1) / monthlyR)).toFixed(0));
  };

  return {
    monthlySalary: sal,
    essentialsAmount,
    essentialsPct: Number(nEss.toFixed(1)),
    emergencyContribution,
    emergencyPct: Number(nEmerg.toFixed(1)),
    psxEquitiesContribution,
    psxEquitiesPct: Number(nPsx.toFixed(1)),
    retirementVpsContribution,
    retirementVpsPct: Number(nRet.toFixed(1)),
    sadaqahOrGoalsContribution,
    sadaqahOrGoalsPct: Number(nSad.toFixed(1)),
    totalMonthlyInvested,
    savingsRatePct,
    projected5YrCorpus: fv(5),
    projected10YrCorpus: fv(10),
    projected20YrCorpus: fv(20),
  };
}

export function computeSalaryExpenseBudget(params: {
  monthlySalary: number;
  actualMonthlyExpenses: number;
  currentEmergencyReserve: number;
  targetEmergencyMonths?: number;
}): SalaryExpenseBudgetResult {
  const sal = Math.max(0, params.monthlySalary);
  const exp = Math.max(0, params.actualMonthlyExpenses);
  const monthsTarget = Math.max(3, Math.min(24, params.targetEmergencyMonths ?? 6));

  const recommendedNeeds = Number((sal * 0.5).toFixed(0));
  const recommendedWants = Number((sal * 0.3).toFixed(0));
  const recommendedSavings = Number((sal * 0.2).toFixed(0));
  const actualMonthlySurplus = Number((sal - exp).toFixed(0));
  const actualSavingsRatePct = sal > 0 ? Number(((actualMonthlySurplus / sal) * 100).toFixed(1)) : 0;

  const emergencyFundRequired = Number((Math.max(exp, recommendedNeeds) * monthsTarget).toFixed(0));
  const currentRes = Math.max(0, params.currentEmergencyReserve);
  const emergencyCoverageMonths =
    exp > 0 ? Number((currentRes / exp).toFixed(1)) : monthsTarget;
  const emergencyGapPkr = Math.max(0, Number((emergencyFundRequired - currentRes).toFixed(0)));

  let status: SalaryExpenseBudgetResult['status'] = 'SURPLUS_HEALTHY';
  if (actualMonthlySurplus < 0) {
    status = 'DEFICIT_ALERT';
  } else if (actualSavingsRatePct < 15) {
    status = 'TIGHT_BUDGET';
  }

  return {
    monthlySalary: sal,
    actualMonthlyExpenses: exp,
    recommendedNeeds,
    recommendedWants,
    recommendedSavings,
    actualMonthlySurplus,
    actualSavingsRatePct,
    emergencyFundRequired,
    emergencyCoverageMonths,
    emergencyGapPkr,
    status,
  };
}

export interface FundReturnMetrics {
  profitLoss: number;
  consolidatedReturnPct: number;
  annualizedReturnPct: number;
  daysHeld: number;
}

export function computeFundReturnMetrics(
  investedAmount: number,
  currentValue: number,
  purchaseDate?: string,
  referenceDateIso?: string,
): FundReturnMetrics {
  const refIso = (referenceDateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const pIso = (purchaseDate || '2026-01-01').slice(0, 10);
  const refMs = Date.parse(`${refIso}T00:00:00Z`);
  const purMs = Date.parse(`${pIso}T00:00:00Z`);
  const daysHeld =
    Number.isFinite(refMs) && Number.isFinite(purMs) && refMs >= purMs
      ? Math.max(1, Math.round((refMs - purMs) / 86_400_000))
      : 1;

  const profitLoss = Number((currentValue - investedAmount).toFixed(2));
  if (investedAmount <= 0) {
    return {
      profitLoss,
      consolidatedReturnPct: 0,
      annualizedReturnPct: 0,
      daysHeld,
    };
  }

  const consolidatedReturnPct = Number(((profitLoss / investedAmount) * 100).toFixed(2));
  if (Math.abs(profitLoss) < 0.01 || currentValue <= 0) {
    return {
      profitLoss,
      consolidatedReturnPct,
      annualizedReturnPct: currentValue <= 0 ? -100 : 0,
      daysHeld,
    };
  }

  const effectiveDays = Math.max(30, daysHeld);
  const ratio = currentValue / investedAmount;
  const rawAnnualized = (Math.pow(ratio, 365 / effectiveDays) - 1) * 100;
  const annualizedReturnPct = Number(
    Math.max(-99.99, Math.min(999.99, rawAnnualized)).toFixed(2),
  );

  return {
    profitLoss,
    consolidatedReturnPct,
    annualizedReturnPct,
    daysHeld,
  };
}

export function computeAggregateFundsReturnMetrics(
  funds: FundAccount[],
  referenceDateIso?: string,
): {
  totalInvested: number;
  totalCurrent: number;
  profitLoss: number;
  consolidatedReturnPct: number;
  annualizedReturnPct: number;
} {
  if (funds.length === 0) {
    return {
      totalInvested: 0,
      totalCurrent: 0,
      profitLoss: 0,
      consolidatedReturnPct: 0,
      annualizedReturnPct: 0,
    };
  }

  let totalInvested = 0;
  let totalCurrent = 0;
  let weightedAnnualSum = 0;
  let weightBase = 0;

  for (const f of funds) {
    totalInvested += f.investedAmount;
    totalCurrent += f.currentValue;
    const m = computeFundReturnMetrics(
      f.investedAmount,
      f.currentValue,
      f.purchaseDate,
      referenceDateIso,
    );
    const w = Math.max(1, f.investedAmount > 0 ? f.investedAmount : f.currentValue);
    weightedAnnualSum += m.annualizedReturnPct * w;
    weightBase += w;
  }

  const profitLoss = Number((totalCurrent - totalInvested).toFixed(2));
  const consolidatedReturnPct =
    totalInvested > 0 ? Number(((profitLoss / totalInvested) * 100).toFixed(2)) : 0;
  const annualizedReturnPct =
    weightBase > 0 ? Number((weightedAnnualSum / weightBase).toFixed(2)) : 0;

  return {
    totalInvested: Number(totalInvested.toFixed(2)),
    totalCurrent: Number(totalCurrent.toFixed(2)),
    profitLoss,
    consolidatedReturnPct,
    annualizedReturnPct,
  };
}





