import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('rules enforce default deny and strict owner isolation', () => {
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rules, /allow list: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /isValidPortfolioAccount\(incoming\(\), userId, portfolioId\)/);
  assert.match(rules, /isValidPsxHolding\(incoming\(\), userId, holdingId\)/);
  assert.match(rules, /isValidFundAccount\(incoming\(\), userId, fundId\)/);
  assert.match(rules, /isValidDividendRecord\(incoming\(\), userId, dividendId\)/);
  assert.match(rules, /isValidPriceAlert\(incoming\(\), userId, alertId\)/);
  assert.match(rules, /isValidTradeTransaction\(incoming\(\), userId, tradeId\)/);
  assert.match(rules, /isValidLoanRecord\(incoming\(\), userId, loanId\)/);
  assert.match(rules, /isValidWealthSettings\(incoming\(\), userId, settingId\)/);
  assert.match(rules, /data\.direction in \['GIVEN', 'BORROWED'\]/);
  assert.match(rules, /data\.status in \['ACTIVE', 'SETTLED'\]/);
  assert.match(rules, /'purchaseDate'/);
  assert.match(rules, /data\.side in \['BUY', 'SELL'\]/);
  assert.match(rules, /data\.status in \['PENDING_CONFIRMATION', 'UPCOMING', 'RECEIVED'\]/);
  assert.match(rules, /strategyType in \['LONG_TERM', 'TRADING_SWING', 'DIVIDEND_INCOME', 'RETIREMENT'\]/);
  assert.match(rules, /freeCash is number && data\.freeCash >= 0/);
  assert.match(rules, /'portfolioId', 'name', 'shares', 'avgCost'/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /isValidPersonalAsset\(incoming\(\), userId, assetId\)/);
  assert.match(rules, /match \/assets\/\{assetId\}/);
  assert.match(rules, /'GOLD_SILVER', 'BANK_CASH', 'NATIONAL_SAVINGS'/);
  assert.match(rules, /'mufapFundCode', 'manualNavLocked'/);
});
