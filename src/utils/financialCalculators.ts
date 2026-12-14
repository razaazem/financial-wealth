import type { TaxFilerStatus } from '../types/portfolio';

// 1. TAX & ZAKAT (8)
export function calculatePakistanSalaryTax(annualTaxableSalary: number): {
  annualTaxableSalary: number;
  annualTax: number;
  monthlyTax: number;
  effectiveRatePct: number;
  netAnnualSalary: number;
  netMonthlySalary: number;
  slabLabel: string;
} {
  const s = Math.max(0, Number(annualTaxableSalary) || 0);
  let annualTax = 0;
  let slabLabel = 'Up to PKR 600,000 (0% Exempt)';

  // Pakistan Finance Act FY2025-26 Salaried Slabs
  if (s <= 600_000) {
    annualTax = 0;
  } else if (s <= 1_200_000) {
    annualTax = (s - 600_000) * 0.01;
    slabLabel = 'PKR 600k – 1.2M (1% above 600k)';
  } else if (s <= 2_200_000) {
    annualTax = 6_000 + (s - 1_200_000) * 0.11;
    slabLabel = 'PKR 1.2M – 2.2M (6k + 11% above 1.2M)';
  } else if (s <= 3_200_000) {
    annualTax = 116_000 + (s - 2_200_000) * 0.23;
    slabLabel = 'PKR 2.2M – 3.2M (116k + 23% above 2.2M)';
  } else if (s <= 4_100_000) {
    annualTax = 346_000 + (s - 3_200_000) * 0.30;
    slabLabel = 'PKR 3.2M – 4.1M (346k + 30% above 3.2M)';
  } else {
    annualTax = 616_000 + (s - 4_100_000) * 0.35;
    slabLabel = 'Above PKR 4.1M (616k + 35% above 4.1M)';
  }

  // 9% surcharge above PKR 10M taxable salary
  if (s > 10_000_000) {
    annualTax *= 1.09;
    slabLabel += ' + 9% High-Earner Surcharge';
  }

  const netAnnualSalary = Math.max(0, s - annualTax);
  return {
    annualTaxableSalary: Number(s.toFixed(0)),
    annualTax: Number(annualTax.toFixed(0)),
    monthlyTax: Number((annualTax / 12).toFixed(0)),
    effectiveRatePct: s > 0 ? Number(((annualTax / s) * 100).toFixed(2)) : 0,
    netAnnualSalary: Number(netAnnualSalary.toFixed(0)),
    netMonthlySalary: Number((netAnnualSalary / 12).toFixed(0)),
    slabLabel,
  };
}

export function calculateBusinessAopTax(annualBusinessIncome: number): {
  annualBusinessIncome: number;
  annualTax: number;
  effectiveRatePct: number;
  netAnnualIncome: number;
  slabLabel: string;
} {
  const inc = Math.max(0, Number(annualBusinessIncome) || 0);
  let tax = 0;
  let slabLabel = 'Up to PKR 600,000 (0%)';

  if (inc <= 600_000) {
    tax = 0;
  } else if (inc <= 1_200_000) {
    tax = (inc - 600_000) * 0.15;
    slabLabel = 'PKR 600k – 1.2M (15% above 600k)';
  } else if (inc <= 1_600_000) {
    tax = 90_000 + (inc - 1_200_000) * 0.20;
    slabLabel = 'PKR 1.2M – 1.6M (90k + 20%)';
  } else if (inc <= 3_200_000) {
    tax = 170_000 + (inc - 1_600_000) * 0.30;
    slabLabel = 'PKR 1.6M – 3.2M (170k + 30%)';
  } else if (inc <= 5_600_000) {
    tax = 650_000 + (inc - 3_200_000) * 0.40;
    slabLabel = 'PKR 3.2M – 5.6M (650k + 40%)';
  } else {
    tax = 1_610_000 + (inc - 5_600_000) * 0.45;
    slabLabel = 'Above PKR 5.6M (1.61M + 45%)';
  }

  if (inc > 10_000_000) {
    tax *= 1.10;
    slabLabel += ' + 10% Surcharge';
  }

  return {
    annualBusinessIncome: Number(inc.toFixed(0)),
    annualTax: Number(tax.toFixed(0)),
    effectiveRatePct: inc > 0 ? Number(((tax / inc) * 100).toFixed(2)) : 0,
    netAnnualIncome: Number(Math.max(0, inc - tax).toFixed(0)),
    slabLabel,
  };
}

export function calculateRentalIncomeTax(
  annualGrossRent: number,
  filerStatus: TaxFilerStatus,
): {
  annualTax: number;
  monthlyTax: number;
  netAnnualRent: number;
  effectiveRatePct: number;
} {
  const rent = Math.max(0, Number(annualGrossRent) || 0);
  let baseTax = 0;
  if (rent <= 300_000) baseTax = 0;
  else if (rent <= 600_000) baseTax = (rent - 300_000) * 0.05;
  else if (rent <= 2_000_000) baseTax = 15_000 + (rent - 600_000) * 0.10;
  else baseTax = 155_000 + (rent - 2_000_000) * 0.25;

  const annualTax = filerStatus === 'NON_FILER' ? baseTax * 2 : baseTax;
  return {
    annualTax: Number(annualTax.toFixed(0)),
    monthlyTax: Number((annualTax / 12).toFixed(0)),
    netAnnualRent: Number(Math.max(0, rent - annualTax).toFixed(0)),
    effectiveRatePct: rent > 0 ? Number(((annualTax / rent) * 100).toFixed(2)) : 0,
  };
}

export function calculatePsxCapitalGainsTax(params: {
  gainAmount: number;
  filerStatus: TaxFilerStatus;
  holdingYears: number;
  acquiredOnOrAfterJuly2024?: boolean;
}): {
  ratePct: number;
  taxAmount: number;
  netGain: number;
  note: string;
} {
  const gain = Math.max(0, Number(params.gainAmount) || 0);
  const acquiredNew = params.acquiredOnOrAfterJuly2024 ?? true;
  let ratePct = 15;
  let note = 'Standard 15% flat CGT for Filers (acquired on/after Jul 1, 2024)';

  if (acquiredNew) {
    if (params.filerStatus === 'FILER') {
      ratePct = 15;
    } else {
      ratePct = 45;
      note = 'Non-Filer progressive CGT ceiling up to 45% (minimum 15%)';
    }
  } else {
    const yrs = Math.max(0, params.holdingYears);
    if (yrs >= 6) ratePct = 0;
    else if (yrs >= 5) ratePct = 5;
    else if (yrs >= 4) ratePct = 7.5;
    else if (yrs >= 3) ratePct = 10;
    else if (yrs >= 2) ratePct = 12.5;
    else ratePct = 15;
    note = `Pre-July 2024 holding (${yrs} yrs) slab rate`;
  }

  const taxAmount = Number(((gain * ratePct) / 100).toFixed(0));
  return {
    ratePct,
    taxAmount,
    netGain: Number((gain - taxAmount).toFixed(0)),
    note,
  };
}

export function calculateDividendTaxTool(
  grossDividend: number,
  filerStatus: TaxFilerStatus,
  isReitOrPowerSpv = false,
): {
  whtRatePct: number;
  whtTax: number;
  netDividend: number;
} {
  const gross = Math.max(0, Number(grossDividend) || 0);
  const baseRate = isReitOrPowerSpv ? 7.5 : 15;
  const whtRatePct = filerStatus === 'FILER' ? baseRate : baseRate * 2;
  const whtTax = Number(((gross * whtRatePct) / 100).toFixed(2));
  return {
    whtRatePct,
    whtTax,
    netDividend: Number((gross - whtTax).toFixed(2)),
  };
}

export function calculatePropertyTax236CK(
  propertyValue: number,
  filerStatus: TaxFilerStatus,
  transactionRole: 'BUYER_236K' | 'SELLER_236C',
): {
  ratePct: number;
  taxAmount: number;
} {
  const val = Math.max(0, Number(propertyValue) || 0);
  let ratePct = 3;
  if (transactionRole === 'BUYER_236K') {
    if (val <= 50_000_000) ratePct = filerStatus === 'FILER' ? 3 : 12;
    else if (val <= 100_000_000) ratePct = filerStatus === 'FILER' ? 3.5 : 16;
    else ratePct = filerStatus === 'FILER' ? 4 : 20;
  } else {
    if (val <= 50_000_000) ratePct = filerStatus === 'FILER' ? 3 : 6;
    else if (val <= 100_000_000) ratePct = filerStatus === 'FILER' ? 3.5 : 7;
    else ratePct = filerStatus === 'FILER' ? 4 : 8;
  }
  return {
    ratePct,
    taxAmount: Number(((val * ratePct) / 100).toFixed(0)),
  };
}

export function calculateZakatTool(params: {
  cashAndSavings: number;
  psxAndFundsValue: number;
  goldSilverValue: number;
  receivables: number;
  shortTermLiabilities: number;
  nisabThresholdPkr: number;
}): {
  netZakatableWealth: number;
  meetsNisab: boolean;
  zakatPayable: number;
} {
  const gross =
    Math.max(0, params.cashAndSavings) +
    Math.max(0, params.psxAndFundsValue) +
    Math.max(0, params.goldSilverValue) +
    Math.max(0, params.receivables);
  const net = Math.max(0, gross - Math.max(0, params.shortTermLiabilities));
  const meetsNisab = net >= Math.max(0, params.nisabThresholdPkr);
  const zakatPayable = meetsNisab ? Number((net * 0.025).toFixed(2)) : 0;
  return {
    netZakatableWealth: Number(net.toFixed(2)),
    meetsNisab,
    zakatPayable,
  };
}

export function calculateShariahPurificationTool(
  grossDividendOrGain: number,
  nonCompliantIncomeRatioPct: number,
): {
  charityPurificationAmount: number;
  halalRetainedAmount: number;
} {
  const gross = Math.max(0, Number(grossDividendOrGain) || 0);
  const ratio = Math.max(0, Math.min(100, Number(nonCompliantIncomeRatioPct) || 0));
  const charity = Number(((gross * ratio) / 100).toFixed(2));
  return {
    charityPurificationAmount: charity,
    halalRetainedAmount: Number((gross - charity).toFixed(2)),
  };
}

// 2. PSX TRADING (7)
export function calculatePsxBrokerageFees(params: {
  shares: number;
  price: number;
  side: 'BUY' | 'SELL';
  commissionRatePct?: number; // Default 0.15%
  sindhTaxRatePct?: number; // Default 15% on commission
}): {
  tradeValue: number;
  brokerageCommission: number;
  cdcCharge: number;
  salesTaxOnCommission: number;
  nccplAndPsxLevy: number;
  totalCharges: number;
  netCashImpact: number;
  breakevenPrice: number;
} {
  const shares = Math.max(0, params.shares);
  const price = Math.max(0, params.price);
  const tradeValue = shares * price;
  const ratePct = params.commissionRatePct ?? 0.15;
  const brokerageCommission = Math.max(shares * 0.03, (tradeValue * ratePct) / 100);
  const cdcCharge = shares * 0.005;
  const nccplAndPsxLevy = tradeValue * 0.0001;
  const salesTaxOnCommission = brokerageCommission * ((params.sindhTaxRatePct ?? 15) / 100);
  const totalCharges = brokerageCommission + cdcCharge + nccplAndPsxLevy + salesTaxOnCommission;
  const netCashImpact =
    params.side === 'BUY' ? tradeValue + totalCharges : Math.max(0, tradeValue - totalCharges);
  const breakevenPrice =
    shares > 0 ? (tradeValue + totalCharges * 2) / shares : price;

  return {
    tradeValue: Number(tradeValue.toFixed(2)),
    brokerageCommission: Number(brokerageCommission.toFixed(2)),
    cdcCharge: Number(cdcCharge.toFixed(2)),
    salesTaxOnCommission: Number(salesTaxOnCommission.toFixed(2)),
    nccplAndPsxLevy: Number(nccplAndPsxLevy.toFixed(2)),
    totalCharges: Number(totalCharges.toFixed(2)),
    netCashImpact: Number(netCashImpact.toFixed(2)),
    breakevenPrice: Number(breakevenPrice.toFixed(2)),
  };
}

export function calculateAverageBuyPrice(
  lots: { shares: number; price: number }[],
): { totalShares: number; totalInvested: number; weightedAvgPrice: number } {
  let totalShares = 0;
  let totalInvested = 0;
  for (const lot of lots) {
    const sh = Math.max(0, Number(lot.shares) || 0);
    const pr = Math.max(0, Number(lot.price) || 0);
    totalShares += sh;
    totalInvested += sh * pr;
  }
  return {
    totalShares: Number(totalShares.toFixed(2)),
    totalInvested: Number(totalInvested.toFixed(2)),
    weightedAvgPrice: totalShares > 0 ? Number((totalInvested / totalShares).toFixed(2)) : 0,
  };
}

export function calculatePositionSize(params: {
  accountCapital: number;
  riskPerTradePct: number;
  entryPrice: number;
  stopLossPrice: number;
}): {
  maxRiskAmountPkr: number;
  riskPerShare: number;
  recommendedShares: number;
  positionCapitalRequired: number;
  portfolioAllocationPct: number;
} {
  const cap = Math.max(0, params.accountCapital);
  const riskPct = Math.max(0.1, Math.min(25, params.riskPerTradePct));
  const maxRiskAmountPkr = (cap * riskPct) / 100;
  const riskPerShare = Math.max(0.01, Math.abs(params.entryPrice - params.stopLossPrice));
  const recommendedShares = Math.floor(maxRiskAmountPkr / riskPerShare);
  const positionCapitalRequired = recommendedShares * Math.max(0, params.entryPrice);
  return {
    maxRiskAmountPkr: Number(maxRiskAmountPkr.toFixed(0)),
    riskPerShare: Number(riskPerShare.toFixed(2)),
    recommendedShares,
    positionCapitalRequired: Number(positionCapitalRequired.toFixed(0)),
    portfolioAllocationPct: cap > 0 ? Number(((positionCapitalRequired / cap) * 100).toFixed(1)) : 0,
  };
}

export function calculateRiskRewardRatio(
  entryPrice: number,
  stopLossPrice: number,
  targetPrice: number,
): {
  riskPerShare: number;
  rewardPerShare: number;
  ratio: number;
  riskPct: number;
  rewardPct: number;
  winRateBreakevenPct: number;
} {
  const riskPerShare = Math.max(0.01, Math.abs(entryPrice - stopLossPrice));
  const rewardPerShare = Math.max(0, Math.abs(targetPrice - entryPrice));
  const ratio = rewardPerShare / riskPerShare;
  const winRateBreakevenPct = ratio > 0 ? (1 / (1 + ratio)) * 100 : 100;
  return {
    riskPerShare: Number(riskPerShare.toFixed(2)),
    rewardPerShare: Number(rewardPerShare.toFixed(2)),
    ratio: Number(ratio.toFixed(2)),
    riskPct: entryPrice > 0 ? Number(((riskPerShare / entryPrice) * 100).toFixed(2)) : 0,
    rewardPct: entryPrice > 0 ? Number(((rewardPerShare / entryPrice) * 100).toFixed(2)) : 0,
    winRateBreakevenPct: Number(winRateBreakevenPct.toFixed(1)),
  };
}

export function calculatePivotPoints(
  high: number,
  low: number,
  close: number,
): {
  pivot: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
} {
  const p = (high + low + close) / 3;
  const r1 = 2 * p - low;
  const s1 = 2 * p - high;
  const r2 = p + (high - low);
  const s2 = p - (high - low);
  const r3 = high + 2 * (p - low);
  const s3 = low - 2 * (high - p);
  const f = (n: number) => Number(n.toFixed(2));
  return { pivot: f(p), r1: f(r1), r2: f(r2), r3: f(r3), s1: f(s1), s2: f(s2), s3: f(s3) };
}

export function calculateFibonacciLevels(
  swingHigh: number,
  swingLow: number,
  trend: 'UPTREND' | 'DOWNTREND' = 'UPTREND',
): { level: string; price: number }[] {
  const diff = Math.abs(swingHigh - swingLow);
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0, 1.272, 1.618];
  return ratios.map((r) => {
    const price =
      trend === 'UPTREND' ? swingHigh - diff * r : swingLow + diff * r;
    return {
      level: `${(r * 100).toFixed(1)}%`,
      price: Number(Math.max(0, price).toFixed(2)),
    };
  });
}

export function calculatePsxCircuitBreakerLimits(prevClose: number): {
  upperLock: number;
  lowerLock: number;
  tickMovePkr: number;
} {
  const close = Math.max(0.01, prevClose);
  // PSX rule: max(7.5%, PKR 1) for normal scripts
  const move = close <= 13.33 ? 1.0 : close * 0.075;
  return {
    upperLock: Number((close + move).toFixed(2)),
    lowerLock: Number(Math.max(0.01, close - move).toFixed(2)),
    tickMovePkr: Number(move.toFixed(2)),
  };
}

// 3. RETURNS & GROWTH (10)
export function calculateSipAndLumpsum(params: {
  initialLumpsum: number;
  monthlySip: number;
  annualReturnPct: number;
  years: number;
}): {
  totalInvested: number;
  futureValue: number;
  totalWealthGain: number;
  wealthMultiplier: number;
} {
  const init = Math.max(0, params.initialLumpsum);
  const sip = Math.max(0, params.monthlySip);
  const yrs = Math.max(1, Math.min(50, params.years));
  const months = yrs * 12;
  const r = Math.max(-50, Math.min(80, params.annualReturnPct)) / 100;
  const mRate = Math.pow(1 + r, 1 / 12) - 1;

  let fv = init * Math.pow(1 + mRate, months);
  if (Math.abs(mRate) > 1e-8) {
    fv += sip * ((Math.pow(1 + mRate, months) - 1) / mRate);
  } else {
    fv += sip * months;
  }
  const totalInvested = init + sip * months;
  const totalWealthGain = fv - totalInvested;
  return {
    totalInvested: Number(totalInvested.toFixed(0)),
    futureValue: Number(fv.toFixed(0)),
    totalWealthGain: Number(totalWealthGain.toFixed(0)),
    wealthMultiplier: totalInvested > 0 ? Number((fv / totalInvested).toFixed(2)) : 0,
  };
}

export function calculateCompoundInterestTool(
  principal: number,
  annualRatePct: number,
  years: number,
  compoundingPerYear = 12,
): { finalAmount: number; interestEarned: number } {
  const p = Math.max(0, principal);
  const r = Math.max(0, annualRatePct) / 100;
  const n = Math.max(1, compoundingPerYear);
  const t = Math.max(0, years);
  const finalAmount = p * Math.pow(1 + r / n, n * t);
  return {
    finalAmount: Number(finalAmount.toFixed(2)),
    interestEarned: Number((finalAmount - p).toFixed(2)),
  };
}

export function calculateCagrTool(
  startValue: number,
  endValue: number,
  years: number,
): { cagrPct: number; totalReturnPct: number; absoluteGain: number } {
  const s = Math.max(0.01, startValue);
  const e = Math.max(0, endValue);
  const y = Math.max(0.1, years);
  const cagrPct = (Math.pow(e / s, 1 / y) - 1) * 100;
  const totalReturnPct = ((e - s) / s) * 100;
  return {
    cagrPct: Number(cagrPct.toFixed(2)),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
    absoluteGain: Number((e - s).toFixed(2)),
  };
}

export function calculateXirr(
  cashflows: { date: string; amount: number }[],
): { xirrPct: number | null; netProfit: number } {
  if (cashflows.length < 2) {
    return { xirrPct: null, netProfit: 0 };
  }
  const parsed = cashflows
    .map((c) => ({ ms: Date.parse(c.date), amount: c.amount }))
    .filter((c) => Number.isFinite(c.ms) && Number.isFinite(c.amount))
    .sort((a, b) => a.ms - b.ms);
  if (parsed.length < 2) return { xirrPct: null, netProfit: 0 };

  const t0 = parsed[0].ms;
  const netProfit = parsed.reduce((s, c) => s + c.amount, 0);
  let rate = 0.15;

  for (let iter = 0; iter < 60; iter++) {
    let f = 0;
    let df = 0;
    for (const c of parsed) {
      const yrs = (c.ms - t0) / (365.25 * 86_400_000);
      const base = Math.max(0.05, 1 + rate);
      f += c.amount / Math.pow(base, yrs);
      df -= (yrs * c.amount) / Math.pow(base, yrs + 1);
    }
    if (Math.abs(f) < 1e-4) break;
    if (Math.abs(df) < 1e-8) break;
    const next = rate - f / df;
    rate = Math.max(-0.9, Math.min(5, next));
  }

  return {
    xirrPct: Number.isFinite(rate) ? Number((rate * 100).toFixed(2)) : null,
    netProfit: Number(netProfit.toFixed(0)),
  };
}

export function calculateInflationImpact(
  amountToday: number,
  inflationPct: number,
  years: number,
): { futureCostEquivalent: number; purchasingPowerTodayPkr: number } {
  const amt = Math.max(0, amountToday);
  const inf = Math.max(0, inflationPct) / 100;
  const yrs = Math.max(0, years);
  const factor = Math.pow(1 + inf, yrs);
  return {
    futureCostEquivalent: Number((amt * factor).toFixed(0)),
    purchasingPowerTodayPkr: Number((amt / factor).toFixed(0)),
  };
}

export function calculateRuleOf72(annualReturnPct: number): {
  yearsToDouble: number;
  yearsToTriple: number;
} {
  const r = Math.max(0.5, annualReturnPct);
  return {
    yearsToDouble: Number((72 / r).toFixed(1)),
    yearsToTriple: Number((114 / r).toFixed(1)),
  };
}

export function calculateSwpPlan(params: {
  initialCorpus: number;
  monthlyWithdrawal: number;
  annualReturnPct: number;
  years: number;
}): { endingCorpus: number; totalWithdrawn: number; exhaustedInMonths: number | null } {
  let bal = Math.max(0, params.initialCorpus);
  const wd = Math.max(0, params.monthlyWithdrawal);
  const mRate = Math.pow(1 + Math.max(-20, params.annualReturnPct) / 100, 1 / 12) - 1;
  const months = Math.max(1, Math.min(600, params.years * 12));
  let totalWithdrawn = 0;
  let exhaustedInMonths: number | null = null;

  for (let m = 1; m <= months; m++) {
    bal = bal * (1 + mRate);
    if (bal >= wd) {
      bal -= wd;
      totalWithdrawn += wd;
    } else {
      totalWithdrawn += bal;
      bal = 0;
      if (exhaustedInMonths === null) exhaustedInMonths = m;
      break;
    }
  }
  return {
    endingCorpus: Number(bal.toFixed(0)),
    totalWithdrawn: Number(totalWithdrawn.toFixed(0)),
    exhaustedInMonths,
  };
}

// 4. DIVIDENDS & CORPORATE ACTIONS (5)
export function calculateDripCompounding(params: {
  initialInvestment: number;
  dividendYieldPct: number;
  priceGrowthPct: number;
  years: number;
  taxFilerStatus: TaxFilerStatus;
}): {
  endingValueWithDrip: number;
  endingValueWithoutDrip: number;
  totalNetDividends: number;
} {
  const wht = params.taxFilerStatus === 'FILER' ? 0.15 : 0.30;
  const netYield = (Math.max(0, params.dividendYieldPct) / 100) * (1 - wht);
  const priceG = Math.max(-30, params.priceGrowthPct) / 100;
  const yrs = Math.max(1, Math.min(40, params.years));

  let dripBal = Math.max(0, params.initialInvestment);
  let totalNetDivs = 0;
  for (let y = 0; y < yrs; y++) {
    const div = dripBal * netYield;
    totalNetDivs += div;
    dripBal = dripBal * (1 + priceG) + div;
  }
  const noDripBal = params.initialInvestment * Math.pow(1 + priceG, yrs);
  return {
    endingValueWithDrip: Number(dripBal.toFixed(0)),
    endingValueWithoutDrip: Number(noDripBal.toFixed(0)),
    totalNetDividends: Number(totalNetDivs.toFixed(0)),
  };
}

export function calculateRightSharesTerp(params: {
  currentPrice: number;
  rightPct: number;
  rightIssuePrice: number;
  sharesHeld: number;
}): {
  terpPrice: number;
  entitledRightShares: number;
  subscriptionCost: number;
  newAvgHoldingPrice: number;
} {
  const ratio = Math.max(0, params.rightPct) / 100;
  const terp = (params.currentPrice + ratio * params.rightIssuePrice) / (1 + ratio);
  const entitled = Math.floor(Math.max(0, params.sharesHeld) * ratio);
  const cost = entitled * params.rightIssuePrice;
  const totalShares = Math.max(1, params.sharesHeld + entitled);
  return {
    terpPrice: Number(terp.toFixed(2)),
    entitledRightShares: entitled,
    subscriptionCost: Number(cost.toFixed(0)),
    newAvgHoldingPrice: Number(
      ((params.sharesHeld * params.currentPrice + cost) / totalShares).toFixed(2),
    ),
  };
}

export function calculateBonusSharesAdjustment(params: {
  sharesHeld: number;
  avgCost: number;
  bonusPct: number;
}): {
  bonusSharesReceived: number;
  totalSharesAfter: number;
  adjustedAvgCost: number;
} {
  const bonus = Math.floor((Math.max(0, params.sharesHeld) * Math.max(0, params.bonusPct)) / 100);
  const total = Math.max(1, params.sharesHeld + bonus);
  const adjCost = (params.sharesHeld * params.avgCost) / total;
  return {
    bonusSharesReceived: bonus,
    totalSharesAfter: total,
    adjustedAvgCost: Number(adjCost.toFixed(2)),
  };
}

// 5. VALUATION (6)
export function calculateDcfIntrinsicValue(params: {
  currentEpsOrFcfPerShare: number;
  growthRate5YrPct: number;
  discountRatePct: number;
  terminalGrowthPct: number;
}): { intrinsicValuePerShare: number; pv5YrCashflows: number; pvTerminalValue: number } {
  const base = Math.max(0, params.currentEpsOrFcfPerShare);
  const g = Math.max(-20, Math.min(60, params.growthRate5YrPct)) / 100;
  const r = Math.max(5, Math.min(40, params.discountRatePct)) / 100;
  const tg = Math.max(0, Math.min(r * 100 - 1, params.terminalGrowthPct)) / 100;

  let pv5 = 0;
  let cf = base;
  for (let y = 1; y <= 5; y++) {
    cf *= 1 + g;
    pv5 += cf / Math.pow(1 + r, y);
  }
  const terminal = (cf * (1 + tg)) / Math.max(0.01, r - tg);
  const pvTerm = terminal / Math.pow(1 + r, 5);
  return {
    intrinsicValuePerShare: Number((pv5 + pvTerm).toFixed(2)),
    pv5YrCashflows: Number(pv5.toFixed(2)),
    pvTerminalValue: Number(pvTerm.toFixed(2)),
  };
}

export function calculateGrahamNumber(
  eps: number,
  bookValuePerShare: number,
  currentPrice = 0,
): { grahamNumber: number; marginOfSafetyPct: number } {
  const safeEps = Math.max(0, eps);
  const safeBvps = Math.max(0, bookValuePerShare);
  const graham = Math.sqrt(22.5 * safeEps * safeBvps);
  const mos =
    graham > 0 && currentPrice > 0 ? ((graham - currentPrice) / graham) * 100 : 0;
  return {
    grahamNumber: Number(graham.toFixed(2)),
    marginOfSafetyPct: Number(mos.toFixed(1)),
  };
}

export function calculateGordonDividendModel(
  nextAnnualDps: number,
  requiredReturnPct: number,
  dividendGrowthPct: number,
): { fairValue: number | null; impliedYieldPct: number } {
  const k = requiredReturnPct / 100;
  const g = dividendGrowthPct / 100;
  if (k <= g) return { fairValue: null, impliedYieldPct: 0 };
  const fv = Math.max(0, nextAnnualDps) / (k - g);
  return {
    fairValue: Number(fv.toFixed(2)),
    impliedYieldPct: fv > 0 ? Number(((nextAnnualDps / fv) * 100).toFixed(2)) : 0,
  };
}

// 6. SAVINGS & BONDS (4)
export function calculateNationalSavingsReturn(params: {
  scheme: 'BEHBOOD' | 'DEFENCE' | 'REGULAR' | 'SPECIAL_SAVINGS';
  principal: number;
  filerStatus: TaxFilerStatus;
}): {
  annualGrossRatePct: number;
  whtRatePct: number;
  monthlyGrossProfit: number;
  monthlyNetProfit: number;
  annualNetProfit: number;
} {
  const rateMap = {
    BEHBOOD: 13.68,
    DEFENCE: 12.6,
    REGULAR: 11.88,
    SPECIAL_SAVINGS: 11.4,
  };
  const annualGrossRatePct = rateMap[params.scheme];
  const whtRatePct =
    params.scheme === 'BEHBOOD' ? 0 : params.filerStatus === 'FILER' ? 15 : 30;
  const annualGross = (Math.max(0, params.principal) * annualGrossRatePct) / 100;
  const annualNet = annualGross * (1 - whtRatePct / 100);
  return {
    annualGrossRatePct,
    whtRatePct,
    monthlyGrossProfit: Number((annualGross / 12).toFixed(0)),
    monthlyNetProfit: Number((annualNet / 12).toFixed(0)),
    annualNetProfit: Number(annualNet.toFixed(0)),
  };
}

export function calculateTbillsYield(params: {
  faceValue: number;
  purchasePrice: number;
  tenorDays: 91 | 182 | 364;
}): { annualizedYieldPct: number; discountGain: number } {
  const face = Math.max(1, params.faceValue);
  const price = Math.max(1, Math.min(face, params.purchasePrice));
  const gain = face - price;
  const yieldPct = (gain / price) * (365 / params.tenorDays) * 100;
  return {
    annualizedYieldPct: Number(yieldPct.toFixed(2)),
    discountGain: Number(gain.toFixed(0)),
  };
}

// 7. LOANS, PLANNING & DEPRECIATION
export function calculateLoanEmi(params: {
  principal: number;
  annualRatePct: number;
  tenureMonths: number;
}): {
  monthlyEmi: number;
  totalPayment: number;
  totalMarkupOrProfit: number;
} {
  const p = Math.max(0, params.principal);
  const n = Math.max(1, Math.round(params.tenureMonths));
  const r = Math.max(0, params.annualRatePct) / 100 / 12;
  const emi =
    r === 0 ? p / n : (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const totalPayment = emi * n;
  return {
    monthlyEmi: Number(emi.toFixed(0)),
    totalPayment: Number(totalPayment.toFixed(0)),
    totalMarkupOrProfit: Number(Math.max(0, totalPayment - p).toFixed(0)),
  };
}

export function calculateVpsTaxCredit(params: {
  annualTaxableIncome: number;
  annualIncomeTax: number;
  annualVpsContribution: number;
}): {
  eligibleContributionLimit: number;
  claimedContribution: number;
  taxCreditPkr: number;
  effectiveInstantBonusPct: number;
} {
  const inc = Math.max(1, params.annualTaxableIncome);
  const tax = Math.max(0, params.annualIncomeTax);
  const limit = inc * 0.2; // Sec 63 ITO 2001: 20% of taxable income
  const claimed = Math.min(Math.max(0, params.annualVpsContribution), limit);
  const credit = (tax / inc) * claimed;
  return {
    eligibleContributionLimit: Number(limit.toFixed(0)),
    claimedContribution: Number(claimed.toFixed(0)),
    taxCreditPkr: Number(credit.toFixed(0)),
    effectiveInstantBonusPct: claimed > 0 ? Number(((credit / claimed) * 100).toFixed(1)) : 0,
  };
}

export function calculateGratuityTool(
  lastDrawnMonthlyBasicSalary: number,
  yearsOfService: number,
  monthsPerYearFactor = 1,
): { totalGratuityPkr: number; eligible: boolean } {
  const yrs = Math.max(0, yearsOfService);
  const roundedYrs = yrs >= 1 ? Math.round(yrs) : 0;
  const eligible = yrs >= 1;
  const total = eligible ? Math.max(0, lastDrawnMonthlyBasicSalary) * roundedYrs * monthsPerYearFactor : 0;
  return {
    totalGratuityPkr: Number(total.toFixed(0)),
    eligible,
  };
}

export function calculateDepreciation(params: {
  assetCost: number;
  salvageValue: number;
  usefulLifeYears: number;
  method: 'STRAIGHT_LINE' | 'REDUCING_BALANCE';
}): {
  annualRatePct: number;
  year1Depreciation: number;
  year1EndingBookValue: number;
} {
  const cost = Math.max(0, params.assetCost);
  const salvage = Math.max(0, Math.min(cost, params.salvageValue));
  const life = Math.max(1, params.usefulLifeYears);

  if (params.method === 'STRAIGHT_LINE') {
    const dep = (cost - salvage) / life;
    return {
      annualRatePct: cost > 0 ? Number(((dep / cost) * 100).toFixed(1)) : 0,
      year1Depreciation: Number(dep.toFixed(0)),
      year1EndingBookValue: Number(Math.max(salvage, cost - dep).toFixed(0)),
    };
  }
  const rate = 1 - Math.pow(Math.max(1, salvage) / Math.max(1, cost), 1 / life);
  const dep = cost * rate;
  return {
    annualRatePct: Number((rate * 100).toFixed(1)),
    year1Depreciation: Number(dep.toFixed(0)),
    year1EndingBookValue: Number(Math.max(salvage, cost - dep).toFixed(0)),
  };
}

// 8. GOLD & CURRENCY (3)
export function calculateGoldValueFromUnits(params: {
  quantity: number;
  unit: 'TOLA' | 'GRAM';
  purityKarat: 24 | 22 | 21 | 18;
  rate24kPerTolaPkr: number;
}): {
  ratePerTolaForPurity: number;
  ratePerGramForPurity: number;
  totalGrams: number;
  totalTolas: number;
  totalValuePkr: number;
} {
  const purityScale = params.purityKarat / 24;
  const ratePerTolaForPurity = params.rate24kPerTolaPkr * purityScale;
  const ratePerGramForPurity = ratePerTolaForPurity / 11.6638;
  const totalTolas = params.unit === 'TOLA' ? params.quantity : params.quantity / 11.6638;
  const totalGrams = params.unit === 'GRAM' ? params.quantity : params.quantity * 11.6638;
  const totalValuePkr = totalTolas * ratePerTolaForPurity;

  return {
    ratePerTolaForPurity: Number(ratePerTolaForPurity.toFixed(0)),
    ratePerGramForPurity: Number(ratePerGramForPurity.toFixed(0)),
    totalGrams: Number(totalGrams.toFixed(3)),
    totalTolas: Number(totalTolas.toFixed(3)),
    totalValuePkr: Number(totalValuePkr.toFixed(0)),
  };
}
