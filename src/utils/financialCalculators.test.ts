import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAverageBuyPrice,
  calculateBonusSharesAdjustment,
  calculateBusinessAopTax,
  calculateCagrTool,
  calculateCompoundInterestTool,
  calculateDcfIntrinsicValue,
  calculateDepreciation,
  calculateDividendTaxTool,
  calculateDripCompounding,
  calculateFibonacciLevels,
  calculateGoldValueFromUnits,
  calculateGordonDividendModel,
  calculateGrahamNumber,
  calculateGratuityTool,
  calculateInflationImpact,
  calculateLoanEmi,
  calculateNationalSavingsReturn,
  calculatePakistanSalaryTax,
  calculatePivotPoints,
  calculatePositionSize,
  calculatePropertyTax236CK,
  calculatePsxBrokerageFees,
  calculatePsxCapitalGainsTax,
  calculatePsxCircuitBreakerLimits,
  calculateRentalIncomeTax,
  calculateRightSharesTerp,
  calculateRiskRewardRatio,
  calculateRuleOf72,
  calculateShariahPurificationTool,
  calculateSipAndLumpsum,
  calculateSwpPlan,
  calculateTbillsYield,
  calculateVpsTaxCredit,
  calculateXirr,
  calculateZakatTool,
} from './financialCalculators';

test('Pakistan Salary, Business, Rental, CGT, Dividend, Property, Zakat & Purification calculators work accurately', () => {
  const exemptSal = calculatePakistanSalaryTax(600000);
  assert.equal(exemptSal.annualTax, 0);

  const midSal = calculatePakistanSalaryTax(2400000);
  assert.equal(midSal.annualTax, 116000 + 200000 * 0.23);
  assert.equal(midSal.monthlyTax, Math.round(midSal.annualTax / 12));

  const biz = calculateBusinessAopTax(2000000);
  assert.ok(biz.annualTax > 250000);

  const rental = calculateRentalIncomeTax(1200000, 'FILER');
  assert.equal(rental.annualTax, 15000 + 600000 * 0.1);

  const cgtFiler = calculatePsxCapitalGainsTax({ gainAmount: 100000, filerStatus: 'FILER', holdingYears: 1 });
  assert.equal(cgtFiler.ratePct, 15);
  assert.equal(cgtFiler.taxAmount, 15000);

  const div = calculateDividendTaxTool(10000, 'NON_FILER');
  assert.equal(div.whtRatePct, 30);
  assert.equal(div.netDividend, 7000);

  const prop = calculatePropertyTax236CK(20000000, 'FILER', 'BUYER_236K');
  assert.equal(prop.ratePct, 3);
  assert.equal(prop.taxAmount, 600000);

  const zakat = calculateZakatTool({
    cashAndSavings: 500000,
    psxAndFundsValue: 1500000,
    goldSilverValue: 300000,
    receivables: 0,
    shortTermLiabilities: 300000,
    nisabThresholdPkr: 180000,
  });
  assert.equal(zakat.meetsNisab, true);
  assert.equal(zakat.netZakatableWealth, 2000000);
  assert.equal(zakat.zakatPayable, 50000);

  const purif = calculateShariahPurificationTool(10000, 1.5);
  assert.equal(purif.charityPurificationAmount, 150);
});

test('PSX Trading calculators compute brokerage, avg buy, position size, R:R, pivots, fib & circuit breakers', () => {
  const brok = calculatePsxBrokerageFees({ shares: 1000, price: 250, side: 'BUY' });
  assert.equal(brok.tradeValue, 250000);
  assert.ok(brok.totalCharges > 400 && brok.breakevenPrice > 250);

  const avg = calculateAverageBuyPrice([
    { shares: 500, price: 200 },
    { shares: 500, price: 240 },
  ]);
  assert.equal(avg.weightedAvgPrice, 220);

  const pos = calculatePositionSize({
    accountCapital: 1000000,
    riskPerTradePct: 2,
    entryPrice: 250,
    stopLossPrice: 230,
  });
  assert.equal(pos.recommendedShares, 1000);

  const rr = calculateRiskRewardRatio(250, 230, 310);
  assert.equal(rr.ratio, 3);
  assert.equal(rr.winRateBreakevenPct, 25);

  const piv = calculatePivotPoints(260, 240, 250);
  assert.equal(piv.pivot, 250);
  assert.equal(piv.r1, 260);
  assert.equal(piv.s1, 240);

  const fib = calculateFibonacciLevels(300, 200, 'UPTREND');
  assert.equal(fib.find((f) => f.level === '50.0%')?.price, 250);

  const limits = calculatePsxCircuitBreakerLimits(200);
  assert.equal(limits.upperLock, 215);
  assert.equal(limits.lowerLock, 185);
});

test('Returns, Dividends, Valuation, Savings, Loans, Planning & Gold calculators compute accurate outputs', () => {
  const sip = calculateSipAndLumpsum({ initialLumpsum: 500000, monthlySip: 25000, annualReturnPct: 18, years: 10 });
  assert.ok(sip.futureValue > sip.totalInvested * 2);

  const ci = calculateCompoundInterestTool(100000, 12, 5, 12);
  assert.ok(ci.finalAmount > 180000);

  const cagr = calculateCagrTool(100000, 200000, 4);
  assert.ok(cagr.cagrPct > 18 && cagr.cagrPct < 19.5);

  const xirr = calculateXirr([
    { date: '2025-01-01', amount: -100000 },
    { date: '2026-01-01', amount: 120000 },
  ]);
  assert.ok(xirr.xirrPct !== null && Math.abs(xirr.xirrPct - 20) < 0.2);

  const inf = calculateInflationImpact(100000, 10, 5);
  assert.ok(inf.futureCostEquivalent > 160000 && inf.purchasingPowerTodayPkr < 63000);

  assert.equal(calculateRuleOf72(18).yearsToDouble, 4);

  const swp = calculateSwpPlan({ initialCorpus: 5000000, monthlyWithdrawal: 60000, annualReturnPct: 14, years: 10 });
  assert.ok(swp.endingCorpus > 3000000 && swp.exhaustedInMonths === null);

  const drip = calculateDripCompounding({
    initialInvestment: 1000000,
    dividendYieldPct: 10,
    priceGrowthPct: 8,
    years: 5,
    taxFilerStatus: 'FILER',
  });
  assert.ok(drip.endingValueWithDrip > drip.endingValueWithoutDrip);

  const terp = calculateRightSharesTerp({ currentPrice: 120, rightPct: 50, rightIssuePrice: 60, sharesHeld: 1000 });
  assert.equal(terp.terpPrice, 100);
  assert.equal(terp.entitledRightShares, 500);

  const bonus = calculateBonusSharesAdjustment({ sharesHeld: 1000, avgCost: 150, bonusPct: 25 });
  assert.equal(bonus.totalSharesAfter, 1250);
  assert.equal(bonus.adjustedAvgCost, 120);

  const dcf = calculateDcfIntrinsicValue({ currentEpsOrFcfPerShare: 25, growthRate5YrPct: 12, discountRatePct: 18, terminalGrowthPct: 5 });
  assert.ok(dcf.intrinsicValuePerShare > 200);

  const graham = calculateGrahamNumber(25, 100, 180);
  assert.ok(graham.grahamNumber > 230 && graham.marginOfSafetyPct > 20);

  const gordon = calculateGordonDividendModel(15, 18, 6);
  assert.equal(gordon.fairValue, 125);

  const nsc = calculateNationalSavingsReturn({ scheme: 'BEHBOOD', principal: 1000000, filerStatus: 'FILER' });
  assert.equal(nsc.whtRatePct, 0);
  assert.equal(nsc.monthlyNetProfit, 11400);

  const tbill = calculateTbillsYield({ faceValue: 100000, purchasePrice: 94000, tenorDays: 182 });
  assert.ok(tbill.annualizedYieldPct > 12);

  const emi = calculateLoanEmi({ principal: 3000000, annualRatePct: 16, tenureMonths: 60 });
  assert.ok(emi.monthlyEmi > 72000 && emi.totalMarkupOrProfit > 1300000);

  const vps = calculateVpsTaxCredit({ annualTaxableIncome: 3000000, annualIncomeTax: 300000, annualVpsContribution: 500000 });
  assert.equal(vps.taxCreditPkr, 50000);

  assert.equal(calculateGratuityTool(150000, 6).totalGratuityPkr, 900000);
  assert.equal(
    calculateDepreciation({ assetCost: 1000000, salvageValue: 200000, usefulLifeYears: 4, method: 'STRAIGHT_LINE' })
      .year1Depreciation,
    200000,
  );

  const gold = calculateGoldValueFromUnits({ quantity: 2, unit: 'TOLA', purityKarat: 22, rate24kPerTolaPkr: 288000 });
  assert.equal(gold.ratePerTolaForPurity, 264000);
  assert.equal(gold.totalValuePkr, 528000);
});
