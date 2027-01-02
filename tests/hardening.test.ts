import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fv,
  historicalCVaR,
  historicalVaR,
  ipmt,
  irr,
  maxDrawdown,
  npv,
  pmt,
  ppmt,
  pv,
  rate,
  solveRateBounded,
  xirr,
  xnpv,
} from '../src/index.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('cashflow-math algebraic property fuzzing & NaN/calendar hardening', () => {
  it('rejects impossible ISO dates, Invalid Date, NaN array elements, and steep non-root Newton plateaus', () => {
    assert.throws(() => xnpv(0.1, [{ date: '2025-02-29', amount: 100 }]), RangeError);
    assert.throws(() => xnpv(0.1, [{ date: new Date('not-a-date'), amount: 100 }]), RangeError);
    assert.throws(() => npv(0.1, [100, Number.NaN]), RangeError);
    assert.throws(() => irr([-100, 120, Number.NaN]), RangeError);
    assert.throws(() => maxDrawdown([100, Number.NaN, 50]), RangeError);
    assert.throws(() => historicalVaR([0.01, Number.NaN, -0.05], 0.95), RangeError);
    // Positive strictly convex function with huge derivative must NEVER return a false Newton root!
    assert.throws(() => solveRateBounded(() => 1000, () => 1e16, 0.1), /No real rate root/);
  });

  it('satisfies TVM inverse laws, principal conservation, and CVaR >= VaR across 120 seeded trials', () => {
    const rng = mulberry32(0xca54f10);
    for (let trial = 0; trial < 120; trial += 1) {
      const r = 0.001 + rng() * 0.03; // periodic rate 0.1% .. 3.1%
      const nper = 6 + Math.floor(rng() * 60);
      const pvVal = 1_000 + rng() * 500_000;
      const fvVal = rng() < 0.5 ? 0 : -(rng() * pvVal * 0.3);
      const when = rng() < 0.5 ? ('end' as const) : ('begin' as const);

      const p = pmt(r, nper, pvVal, fvVal, when);
      assert.ok(Math.abs(pv(r, nper, p, fvVal, when) - pvVal) < 1e-4);
      assert.ok(Math.abs(fv(r, nper, p, pvVal, when) - fvVal) < 1e-4);
      assert.ok(Math.abs(rate(nper, p, pvVal, fvVal, when) - r) < 1e-6);

      let principalTotal = 0;
      for (let k = 1; k <= nper; k += 1) {
        const ip = ipmt(r, k, nper, pvVal, fvVal, when);
        const pp = ppmt(r, k, nper, pvVal, fvVal, when);
        assert.ok(Math.abs(ip + pp - p) < 1e-7);
        principalTotal += pp;
      }
      const expectedPrincipal = -(pvVal + (when === 'begin' ? fvVal / (1 + r) : fvVal));
      assert.ok(Math.abs(principalTotal - expectedPrincipal) < 1e-3);

      // Dated XIRR -> XNPV residual ~ 0
      const cfs = [
        { date: 1_700_000_000_000, amount: -pvVal },
        { date: 1_700_000_000_000 + 180 * 86_400_000, amount: pvVal * (0.4 + rng() * 0.3) },
        { date: 1_700_000_000_000 + 540 * 86_400_000, amount: pvVal * (0.7 + rng() * 0.6) },
      ];
      const solvedXirr = xirr(cfs);
      assert.ok(Math.abs(xnpv(solvedXirr, cfs)) < 1e-3);

      // CVaR >= VaR >= 0
      const rets = Array.from({ length: 40 }, () => (rng() - 0.48) * 0.08);
      const v95 = historicalVaR(rets, 0.95);
      const cv95 = historicalCVaR(rets, 0.95);
      assert.ok(cv95 + 1e-12 >= v95 && v95 >= 0);
    }
  });
});
