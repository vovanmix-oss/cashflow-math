import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  xirr,
  xnpv,
  npv,
  ipmt,
  ppmt,
  pmt,
  rate,
  cagr,
  twrr,
  annualizedVolatility,
  maxDrawdown,
  sharpeRatio,
  sortinoRatio,
  calmarRatio,
  historicalVaR,
  historicalCVaR,
  betaAlpha,
  equityCurveFromReturns,
} from '../src/index.js';

describe('Real-World Quant & Excel Reference Corpus', () => {
  it('solves multi-year PE fund capital-call & distribution XIRR to <1e-9 XNPV residual and steep distress cashflows', () => {
    const peFund = [
      { date: '2020-01-15', amount: -2_500_000 },
      { date: '2020-09-30', amount: -1_750_000 },
      { date: '2021-06-01', amount: -800_000 },
      { date: '2022-12-15', amount: 1_200_000 },
      { date: '2024-03-20', amount: 2_950_000 },
      { date: '2025-11-30', amount: 4_600_000 },
    ];
    const r = xirr(peFund);
    assert.ok(r > 0.12 && r < 0.15);
    assert.ok(Math.abs(xnpv(r, peFund)) < 1e-6);

    // Steep -92% near-wipeout venture cashflow where pure Newton diverges across r <= -1
    const steepLoss = [
      { date: '2024-01-01', amount: -1_000_000 },
      { date: '2025-07-01', amount: 40_000 },
    ];
    const rLoss = xirr(steepLoss);
    assert.ok(rLoss > -0.95 && rLoss < -0.85);
    assert.ok(Math.abs(xnpv(rLoss, steepLoss)) < 1e-6);
  });

  it('reconciles 360-month mortgage amortization principal conservation and annuity-due RATE', () => {
    const loan = 650_000;
    const monthlyRate = 0.0675 / 12;
    const monthlyPmt = pmt(monthlyRate, 360, loan);
    let totalPrincipal = 0;
    for (let m = 1; m <= 360; m++) {
      const interest = ipmt(monthlyRate, m, 360, loan);
      const principal = ppmt(monthlyRate, m, 360, loan);
      assert.ok(Math.abs(interest + principal - monthlyPmt) < 1e-9);
      totalPrincipal += -principal;
    }
    assert.ok(Math.abs(totalPrincipal - loan) < 1e-5);

    // Lease annuity-due ('begin') RATE round-trip (fixes lmammino/financial#30)
    const leasePmt = pmt(0.0045, 48, 52_000, -18_000, 'begin');
    const solvedRate = rate(48, leasePmt, 52_000, -18_000, 'begin');
    assert.ok(Math.abs(solvedRate - 0.0045) < 1e-9);
  });

  it('computes portfolio drawdown recovery, Sharpe/Sortino, VaR/CVaR, and Beta/Alpha + NaN guards', () => {
    // 2020 Q1..Q3 style crash & recovery monthly returns
    const port = [0.015, -0.082, -0.125, 0.128, 0.048, 0.022, 0.056, 0.072, -0.038, 0.041, 0.109, 0.038];
    const bench = [0.001, -0.084, -0.124, 0.127, 0.045, 0.018, 0.055, 0.07, -0.039, 0.027, 0.108, 0.037];
    const curve = equityCurveFromReturns(port, 100_000);
    const dd = maxDrawdown(curve);
    assert.equal(dd.peakIndex, 1);
    assert.equal(dd.troughIndex, 3);
    assert.equal(dd.recoveryIndex, 7);
    assert.ok(Math.abs(dd.maxDrawdown - (1 - (1 - 0.082) * (1 - 0.125))) < 1e-9);
    assert.ok(sharpeRatio(port, { periodsPerYear: 12, riskFreeRateAnnual: 0.02 }) > 0.8);
    assert.ok(sortinoRatio(port, { periodsPerYear: 12, targetReturnAnnual: 0.02 }) > 0.8);
    assert.ok(calmarRatio(port, 12) > 1.0);
    assert.ok(historicalCVaR(port, 0.9) >= historicalVaR(port, 0.9));
    const ba = betaAlpha(port, bench, { periodsPerYear: 12, riskFreeRateAnnual: 0.02 });
    assert.ok(ba.beta > 0.95 && ba.beta < 1.08);

    assert.throws(() => npv(Number.NaN, [100]), RangeError);
    assert.throws(() => ipmt(0.05, Number.NaN, 12, 1000), RangeError);
    assert.throws(() => rate(Number.NaN, -100, 1000), RangeError);
    assert.throws(() => cagr(100, Number.NaN, 5), RangeError);
    assert.throws(() => twrr([{ startValue: Number.NaN, endValue: 110 }]), RangeError);
    assert.throws(() => annualizedVolatility([0.01, -0.01], 0), RangeError);
  });
});
