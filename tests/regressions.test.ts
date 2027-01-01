import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mirr, pmt, xirr, xnpv, sharpeRatio, sortinoRatio, calmarRatio, historicalVaR, historicalCVaR, betaAlpha } from '../src/index.js';

describe('cashflow-math domain & edge-case regressions', () => {
  it('rejects invalid financeRate/reinvestRate in mirr', () => {
    assert.throws(() => mirr([-100, 60, 60], -1, 0.05), RangeError);
    assert.throws(() => mirr([-100, 60, 60], 0.05, -1.5), RangeError);
    assert.throws(() => mirr([-100, 60, 60], Number.NaN, 0.05), RangeError);
  });

  it('rejects non-finite dates/amounts/daysPerYear and identical-date xirr', () => {
    assert.throws(() => xnpv(0.1, [{ date: Number.NaN, amount: 100 }]), RangeError);
    assert.throws(() => xnpv(0.1, [{ date: '2025-01-01', amount: Number.POSITIVE_INFINITY }]), RangeError);
    assert.throws(() => xnpv(0.1, [{ date: '2025-01-01', amount: 100 }], { daysPerYear: 0 }), RangeError);
    assert.throws(
      () =>
        xirr([
          { date: '2025-01-01', amount: -1000 },
          { date: '2025-01-01', amount: 1200 },
        ]),
      /distinct dates/i,
    );
  });

  it('validates pmt and portfolio risk/return parameters', () => {
    assert.throws(() => pmt(-1, 12, 1000), RangeError);
    assert.throws(() => pmt(0.05, Number.NaN, 1000), RangeError);
    assert.throws(() => sharpeRatio([0.01, -0.01, 0.02], { periodsPerYear: 0 }), RangeError);
    assert.throws(() => sharpeRatio([0.01, -0.01, 0.02], { riskFreeRateAnnual: -1.2 }), RangeError);
    assert.throws(() => sortinoRatio([0.01, -0.01, 0.02], { targetReturnAnnual: -1 }), RangeError);
    assert.throws(() => calmarRatio([0.01, -0.02], -5), RangeError);
    assert.throws(() => historicalVaR([0.01, -0.02], 1), RangeError);
    assert.throws(() => historicalCVaR([0.01, -0.02], 0), RangeError);
    assert.throws(() => betaAlpha([0.01, 0.02], [0.01, 0.015], { periodsPerYear: 0 }), RangeError);
  });
});
