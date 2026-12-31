import assert from 'node:assert/strict';
import test from 'node:test';
import {
  betaAlpha,
  calmarRatio,
  equityCurveFromReturns,
  historicalCVaR,
  historicalVaR,
  ipmt,
  irr,
  maxDrawdown,
  mirr,
  pmt,
  ppmt,
  rate,
  sharpeRatio,
  sortinoRatio,
  twrr,
  ulcerIndex,
  xirr,
  xnpv,
} from '../src/index.js';

function assertClose(actual: number, expected: number, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps, `Expected ${actual} to be within ${eps} of ${expected}`);
}

test('XIRR, XNPV, IRR, MIRR, PMT, and annuity-due RATE converge accurately on steep and Excel reference fixtures', () => {
  // Excel official XIRR documentation example: result = 0.373362535 (37.33625%)
  const excelFlows = [
    { amount: -10000, date: '2008-01-01' },
    { amount: 2750, date: '2008-03-01' },
    { amount: 4250, date: '2008-10-30' },
    { amount: 3250, date: '2009-02-15' },
    { amount: 2750, date: '2009-04-01' },
  ];
  const r = xirr(excelFlows);
  assertClose(r, 0.373362535, 1e-6);
  assertClose(xnpv(r, excelFlows), 0, 1e-7);

  // Near-total-loss cashflow (-94% return) where naive Newton steps below -1.0 and throws NaN (nodejs-xirr#21 / financial#29)
  const nearLoss = xirr([
    { amount: -100_000, date: '2024-01-01' },
    { amount: 6_000, date: '2025-01-01' },
  ]);
  assert.ok(Number.isFinite(nearLoss) && nearLoss > -0.95 && nearLoss < -0.93);

  // Annuity-due RATE (`when: 'begin'`) regression test (fixes lmammino/financial#30 returning -100%)
  const monthlyPayment = pmt(0.06 / 12, 36, 25000, 0, 'begin');
  const solvedMonthlyRate = rate(36, monthlyPayment, 25000, 0, 'begin');
  assertClose(solvedMonthlyRate * 12, 0.06, 1e-6);

  // Principal + interest decomposition must equal total payment on every period
  for (const period of [1, 12, 36]) {
    assertClose(
      ipmt(0.06 / 12, period, 36, 25000, 0, 'end') + ppmt(0.06 / 12, period, 36, 25000, 0, 'end'),
      pmt(0.06 / 12, 36, 25000, 0, 'end'),
      1e-8,
    );
  }

  // Excel IRR & MIRR reference example: [-120000, 39000, 30000, 21000, 37000, 46000]
  assertClose(irr([-120000, 39000, 30000, 21000, 37000, 46000]), 0.13073554, 1e-6);
  assertClose(mirr([-120000, 39000, 30000, 21000, 37000, 46000], 0.10, 0.12), 0.12609413, 1e-6);
});

test('Quantitative portfolio analytics: TWRR, Max Drawdown recovery, Sharpe, Sortino, VaR/CVaR, Ulcer, Beta/Alpha', () => {
  // TWRR neutralizes external $50k deposit mid-year
  const timeWeighted = twrr([
    { startValue: 100_000, endValue: 110_000 }, // +10%
    { startValue: 110_000, netFlow: 50_000, endValue: 176_000 }, // 176k / 160k = +10%
  ]);
  assertClose(timeWeighted, 0.21, 1e-9); // 1.1 * 1.1 - 1 = 21%

  const rets = [0.02, 0.03, -0.10, -0.05, 0.08, 0.06, 0.04, -0.01, 0.03, 0.02];
  const curve = equityCurveFromReturns(rets, 100);
  const dd = maxDrawdown(curve);
  // Peak after +2%, +3% = 105.06 (idx 2), drops -10% then -5% -> 89.8263 (idx 4, drop = 14.5%), recovers at idx 6 (102.79 -> idx 7 = 106.91)
  assertClose(dd.maxDrawdown, 1 - 0.9 * 0.95, 1e-9);
  assert.equal(dd.peakIndex, 2);
  assert.equal(dd.troughIndex, 4);
  assert.equal(dd.recoveryIndex, 7);

  assert.ok(sharpeRatio(rets) > 0);
  assert.ok(sortinoRatio(rets) > 0);
  assert.ok(calmarRatio(rets) > 0);
  assert.ok(ulcerIndex(curve) > 0);
  assert.ok(historicalCVaR(rets, 0.9) >= historicalVaR(rets, 0.9));

  const bench = rets.map((r) => r * 0.5);
  const { beta } = betaAlpha(rets, bench);
  assertClose(beta, 2.0, 1e-6);
});
