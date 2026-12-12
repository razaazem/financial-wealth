import * as XLSX from 'xlsx';
import type {
  DividendRecord,
  EvaluatedAlert,
  FundAccount,
  Kmi30Stock,
  MufapFundNav,
  PortfolioSummary,
  PsxHolding,
  ShariahCategorySlice,
  TaxFilerStatus,
  TradeTransaction,
} from '../types/portfolio';
import { computeRebalancePlan } from './portfolioMath';

export interface ExcelExportPayload {
  portfolioName?: string;
  summary: PortfolioSummary;
  holdings: PsxHolding[];
  funds: FundAccount[];
  dividends: DividendRecord[];
  evaluatedAlerts: EvaluatedAlert[];
  shariahBreakdown: ShariahCategorySlice[];
  kmi30Universe: Kmi30Stock[];
  universeMap: Record<string, Kmi30Stock>;
  taxFilerStatus: TaxFilerStatus;
  mufapNavs?: MufapFundNav[];
  trades?: TradeTransaction[];
}

export function buildPortfolioWorkbook(payload: ExcelExportPayload): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const {
    portfolioName = 'Main Shariah Portfolio',
    summary,
    holdings,
    funds,
    dividends,
    evaluatedAlerts,
    shariahBreakdown,
    kmi30Universe,
    universeMap,
    taxFilerStatus,
    mufapNavs = [],
    trades = [],
  } = payload;

  // 1. Executive Summary
  const summaryRows = [
    { Metric: 'Portfolio Name', Value: portfolioName },
    { Metric: 'Report Generated', Value: new Date().toISOString().slice(0, 10) },
    { Metric: 'Tax Filer Status', Value: taxFilerStatus },
    { Metric: 'Total Combined Net Worth (PKR)', Value: summary.totalNetWorth },
    { Metric: 'PSX Equities Market Value (PKR)', Value: summary.psxMarketValue },
    { Metric: 'PSX Equities Cost Basis (PKR)', Value: summary.psxCostBasis },
    { Metric: 'PSX Unrealized P&L (PKR)', Value: summary.psxUnrealizedPnl },
    { Metric: 'PSX Unrealized Return (%)', Value: summary.psxUnrealizedPnlPct },
    { Metric: 'Mutual Funds & Retirement Value (PKR)', Value: summary.fundsTotalValue },
    { Metric: 'Mutual Funds & Retirement Cost (PKR)', Value: summary.fundsTotalInvested },
    { Metric: 'Mutual Funds & Retirement Return (%)', Value: summary.fundsPnlPct },
    { Metric: 'Received Net Dividends (PKR)', Value: summary.receivedDividendsNet },
    { Metric: 'Upcoming Net Dividends (PKR)', Value: summary.upcomingDividendsNet },
    { Metric: 'Projected Annual Net Dividend Income (PKR)', Value: summary.projectedAnnualDividendNet },
    { Metric: 'Portfolio Net Dividend Yield (%)', Value: summary.portfolioDividendYieldPct },
    { Metric: 'Shariah Charity Purification Due (PKR)', Value: summary.shariahPurificationDue },
    { Metric: 'Distinct PSX Holdings', Value: summary.distinctStockCount },
    { Metric: 'Mutual Fund & Retirement Accounts', Value: funds.length },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');

  // 2. PSX Equity Holdings
  const holdingRows = holdings.map((h) => {
    const q = universeMap[h.symbol];
    const livePrice = q ? q.price : h.currentPrice;
    const marketValue = Number((h.shares * livePrice).toFixed(2));
    const costBasis = Number((h.shares * h.avgCost).toFixed(2));
    const pnl = Number((marketValue - costBasis).toFixed(2));
    const pnlPct = costBasis > 0 ? Number(((pnl / costBasis) * 100).toFixed(2)) : 0;
    const weightPct =
      summary.psxMarketValue > 0
        ? Number(((marketValue / summary.psxMarketValue) * 100).toFixed(2))
        : 0;

    return {
      Symbol: h.symbol,
      Company: h.name,
      ShariahCategory: q?.shariahCategory ?? h.shariahCategory,
      KMI30: h.isKmi30 ? 'Yes' : 'No',
      Shares: h.shares,
      AvgCost_PKR: h.avgCost,
      LivePrice_PKR: livePrice,
      CostBasis_PKR: costBasis,
      MarketValue_PKR: marketValue,
      UnrealizedPnL_PKR: pnl,
      Return_Pct: pnlPct,
      PortfolioWeight_Pct: weightPct,
      PE_Ratio: q?.ratios.peRatio ?? '-',
      DivYield_Pct: q?.ratios.dividendYieldPct ?? '-',
      Purification_Pct: q?.shariahScreening.charityPurificationPct ?? 0,
      Source: h.source,
    };
  });
  const wsHoldings = XLSX.utils.json_to_sheet(holdingRows);
  XLSX.utils.book_append_sheet(wb, wsHoldings, 'PSX Holdings');

  // 3. Shariah Diversification & KMI-30 Financial Ratios
  const shariahRows = shariahBreakdown.map((s) => ({
    ShariahCategory: s.category,
    StockCount: s.stockCount,
    Symbols: s.symbols.join(', '),
    MarketValue_PKR: s.marketValue,
    CostBasis_PKR: s.costBasis,
    Weight_Pct: s.weightPct,
  }));
  const wsShariah = XLSX.utils.json_to_sheet(shariahRows);
  XLSX.utils.book_append_sheet(wb, wsShariah, 'Shariah Diversification');

  const kmiRows = kmi30Universe.map((s) => ({
    Symbol: s.symbol,
    Name: s.name,
    ShariahCategory: s.shariahCategory,
    Price_PKR: s.price,
    Change_Pct: s.changePct,
    PE: s.ratios.peRatio,
    EPS_PKR: s.ratios.eps,
    PB: s.ratios.pbRatio,
    ROE_Pct: s.ratios.roePct,
    DivYield_Pct: s.ratios.dividendYieldPct,
    PayoutRatio_Pct: s.ratios.payoutRatioPct,
    DebtToEquity: s.ratios.debtToEquity,
    DebtToAssets_Pct: s.shariahScreening.debtToAssetsPct,
    NonCompliantIncome_Pct: s.shariahScreening.nonCompliantIncomePct,
    Purification_Pct: s.shariahScreening.charityPurificationPct,
    Status: s.shariahScreening.compliantStatus,
  }));
  const wsKmi = XLSX.utils.json_to_sheet(kmiRows);
  XLSX.utils.book_append_sheet(wb, wsKmi, 'KMI-30 Ratios');

  // 4. Mutual Funds & Retirement Accounts
  const fundRows = funds.map((f) => {
    const gain = Number((f.currentValue - f.investedAmount).toFixed(2));
    const returnPct =
      f.investedAmount > 0 ? Number(((gain / f.investedAmount) * 100).toFixed(2)) : 0;
    return {
      Provider: f.provider,
      FundName: f.fundName,
      AccountType: f.accountType,
      RiskProfile: f.riskProfile,
      Units: f.units,
      NAV_PKR: f.nav,
      Invested_PKR: f.investedAmount,
      CurrentValue_PKR: f.currentValue,
      Gain_PKR: gain,
      Return_Pct: returnPct,
      Source: f.lastUpdatedSource,
    };
  });
  const wsFunds = XLSX.utils.json_to_sheet(fundRows);
  XLSX.utils.book_append_sheet(wb, wsFunds, 'Funds & Retirement');

  // 5. Dividend Ledger
  const divRows = dividends
    .filter((d) => d.status !== 'PENDING_CONFIRMATION')
    .map((d) => ({
      Symbol: d.symbol,
      Status: d.status,
      ExDate: d.exDate,
      PayoutDate: d.payoutDate,
      DPS_PKR: d.dps,
      SharesHeld: d.sharesHeld,
      GrossAmount_PKR: d.grossAmount,
      WHT_Pct: Number((d.whtRate * 100).toFixed(0)),
      NetAmount_PKR: d.netAmount,
    }));
  const wsDiv = XLSX.utils.json_to_sheet(divRows);
  XLSX.utils.book_append_sheet(wb, wsDiv, 'Dividend Ledger');

  // 6. Alerts
  const alertRows = evaluatedAlerts.map((ea) => ({
    Symbol: ea.alert.symbol,
    Type: ea.alert.alertType,
    Threshold: ea.alert.threshold,
    CurrentValue: ea.currentMetricValue,
    Status: ea.triggered ? 'TRIGGERED' : ea.alert.isActive ? 'WATCHING' : 'PAUSED',
    Details: ea.reason,
    Note: ea.alert.note,
  }));
  const wsAlerts = XLSX.utils.json_to_sheet(alertRows);
  XLSX.utils.book_append_sheet(wb, wsAlerts, 'Alerts');

  // 7. PSX Weightage Rebalance Plan
  const rebalancePlan = computeRebalancePlan({
    holdings,
    universeMap,
    strategy: 'PSX_INDEX_WEIGHT',
  });
  const rebalanceRows = rebalancePlan.rows.map((r) => ({
    Symbol: r.symbol,
    Category: r.shariahCategory,
    LivePrice_PKR: r.livePrice,
    CurrentShares: r.currentShares,
    CurrentWeight_Pct: r.currentWeightPct,
    PSX_IndexTarget_Pct: r.targetWeightPct,
    Drift_Pct: r.driftPct,
    Action: r.action,
    TradeShares: r.deltaShares,
    TradeAmount_PKR: r.deltaPkr,
    TargetShares: r.targetShares,
  }));
  const wsRebalance = XLSX.utils.json_to_sheet(rebalanceRows);
  XLSX.utils.book_append_sheet(wb, wsRebalance, 'PSX Rebalance');

  // 8. MUFAP Fund Holdings %
  if (mufapNavs.length > 0) {
    const mufapHoldingRows = mufapNavs.flatMap((m) =>
      (m.topHoldings ?? []).map((th) => ({
        FundCode: m.fundCode,
        FundName: m.fundName,
        Category: m.category,
        NAV_PKR: m.nav,
        YTD_Return_Pct: m.ytdReturnPct,
        Holding: th.name,
        Ticker: th.symbol ?? '-',
        Sector: th.sector,
        Weight_Pct: th.pct,
      })),
    );
    if (mufapHoldingRows.length > 0) {
      const wsMufapHoldings = XLSX.utils.json_to_sheet(mufapHoldingRows);
      XLSX.utils.book_append_sheet(wb, wsMufapHoldings, 'MUFAP Fund Holdings %');
    }
  }

  // 9. Trade History (Buy / Sell Executions)
  if (trades.length > 0) {
    const tradeRows = trades.map((t) => ({
      Date: t.tradeDate,
      Side: t.side,
      Symbol: t.symbol,
      Shares: t.shares,
      Price_PKR: t.price,
      TotalAmount_PKR: t.totalAmount,
      RealizedPnL_PKR: t.side === 'SELL' ? t.realizedPnl : 0,
      Note: t.note,
    }));
    const wsTrades = XLSX.utils.json_to_sheet(tradeRows);
    XLSX.utils.book_append_sheet(wb, wsTrades, 'Trade History');
  }

  return wb;
}

export function downloadPortfolioExcel(payload: ExcelExportPayload): string {
  const wb = buildPortfolioWorkbook(payload);
  const filename = `Mizan_PSX_Shariah_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}
