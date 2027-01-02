import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  annualizedVolatility,
  betaAlpha,
  brentRoot,
  cagr,
  calmarRatio,
  drawdownSeries,
  equityCurveFromReturns,
  fv,
  historicalCVaR,
  historicalVaR,
  ipmt,
  irr,
  maxDrawdown,
  mean,
  mirr,
  npv,
  pmt,
  ppmt,
  pv,
  rate,
  sampleStdDev,
  sharpeRatio,
  solveRateBounded,
  sortinoRatio,
  twrr,
  ulcerIndex,
  xirr,
  xnpv,
} from '../dist/index.js';

let passed = 0;

// 1-10: XIRR & XNPV realistic scenarios
const peJCurve = [
  { date: '2020-01-01', amount: -5_000_000 },
  { date: '2021-01-01', amount: -3_000_000 },
  { date: '2023-06-15', amount: 2_500_000 },
  { date: '2025-12-31', amount: 11_200_000 },
];
const peIrr = xirr(peJCurve);
assert.ok(Math.abs(xnpv(peIrr, peJCurve)) < 1e-4);
passed += 1;

const ventureLoss = [
  { date: '2022-01-01', amount: -1_000_000 },
  { date: '2025-01-01', amount: 80_000 },
];
const lossIrr = xirr(ventureLoss);
assert.ok(lossIrr < -0.5 && lossIrr > -1);
assert.ok(Math.abs(xnpv(lossIrr, ventureLoss)) < 1e-6);
passed += 1;

const billionaireScale = [
  { date: '2025-01-01', amount: -1_000_000_000 },
  { date: '2026-01-01', amount: 1_100_000_000 },
];
assert.ok(Math.abs(xirr(billionaireScale) - 0.1) < 1e-8);
passed += 1;

const unorderedDates = [
  { date: new Date('2026-01-01T00:00:00Z'), amount: 1210 },
  { date: new Date('2024-01-01T00:00:00Z'), amount: -1000 },
];
assert.ok(Math.abs(xirr(unorderedDates, { daysPerYear: 365.5 }) - 0.1) < 1e-3);
passed += 1;

assert.equal(xnpv(0.05, []), 0);
passed += 1;

// Impossible ISO calendar date & Invalid Date must throw RangeError
assert.throws(() => xnpv(0.1, [{ date: '2025-02-31', amount: 100 }]), RangeError);
passed += 1;
assert.throws(() => xnpv(0.1, [{ date: new Date('invalid'), amount: 100 }]), RangeError);
passed += 1;

// Periodic IRR, NPV, MIRR
const rIrr = irr([-1000, 400, 400, 400]);
assert.ok(Math.abs(-1000 + npv(rIrr, [400, 400, 400])) < 1e-7);
passed += 1;

const mRate = mirr([-1000, 300, 400, 500], 0.08, 0.05);
assert.ok(mRate > 0.05 && mRate < 0.1);
passed += 1;

assert.throws(() => npv(0.05, [100, Number.NaN]), RangeError);
passed += 1;

// 11-20: Mortgage, Lease (annuity-due), Zero-Rate, Amortization Conservation
const mortPmt = pmt(0.065 / 12, 360, 500_000);
assert.ok(Math.abs(pv(0.065 / 12, 360, mortPmt) - 500_000) < 1e-6);
passed += 1;

let principalSum = 0;
for (let per = 1; per <= 360; per += 1) {
  const ip = ipmt(0.065 / 12, per, 360, 500_000);
  const pp = ppmt(0.065 / 12, per, 360, 500_000);
  assert.ok(Math.abs(ip + pp - mortPmt) < 1e-9);
  principalSum += pp;
}
assert.ok(Math.abs(principalSum + 500_000) < 1e-4);
passed += 1;

const leasePmt = pmt(0.005, 36, 45_000, -15_000, 'begin');
assert.ok(Math.abs(rate(36, leasePmt, 45_000, -15_000, 'begin') - 0.005) < 1e-8);
passed += 1;

assert.equal(ipmt(0.005, 1, 36, 45_000, -15_000, 'begin'), 0);
passed += 1;

const zeroPmt = pmt(0, 24, 24_000);
assert.equal(zeroPmt, -1000);
assert.equal(fv(0, 24, zeroPmt, 24_000), 0);
assert.equal(pv(0, 24, zeroPmt, 0), 24_000);
passed += 1;

assert.throws(() => fv(Number.NaN, 12, -100, 1000), RangeError);
passed += 1;
assert.throws(() => pv(-1, 12, -100, 1000), RangeError);
passed += 1;
assert.throws(() => ipmt(0.01, 0, 12, 1000), RangeError);
passed += 1;

assert.ok(Math.abs(brentRoot((x) => x * x - 2, 0, 2) - Math.SQRT2) < 1e-10);
passed += 1;
assert.throws(() => solveRateBounded((x) => x * x + 10, (x) => 2 * x), /No real rate root/);
passed += 1;

// 21-32: Portfolio analytics & NaN defense
const rets = [0.015, -0.022, 0.008, -0.035, 0.019, 0.011, -0.005, 0.024];
const bench = [0.01, -0.015, 0.005, -0.025, 0.012, 0.009, -0.003, 0.018];

assert.ok(mean(rets) > 0);
passed += 1;
assert.ok(sampleStdDev(rets) > 0);
passed += 1;
assert.ok(annualizedVolatility(rets, 252) > 0);
passed += 1;
assert.ok(Number.isFinite(sharpeRatio(rets, { riskFreeRateAnnual: 0.04 })));
passed += 1;
assert.ok(Number.isFinite(sortinoRatio(rets, { targetReturnAnnual: 0.04 })));
passed += 1;
assert.ok(calmarRatio(rets, 252) !== 0);
passed += 1;

const curve = equityCurveFromReturns(rets, 10_000);
const dd = maxDrawdown(curve);
assert.ok(dd.maxDrawdown > 0 && dd.troughIndex > dd.peakIndex);
assert.ok(ulcerIndex(curve) > 0);
assert.equal(drawdownSeries(curve).length, curve.length);
passed += 1;

const var95 = historicalVaR(rets, 0.95);
const cvar95 = historicalCVaR(rets, 0.95);
assert.ok(cvar95 >= var95 && var95 >= 0);
passed += 1;

const ba = betaAlpha(rets, bench, { riskFreeRateAnnual: 0.03 });
assert.ok(ba.beta > 0 && Number.isFinite(ba.alphaAnnual));
passed += 1;

const tw = twrr([
  { startValue: 100_000, endValue: 110_000 },
  { startValue: 110_000, netFlow: 50_000, endValue: 176_000 },
]);
assert.ok(Math.abs(tw - 0.21) < 1e-9);
assert.ok(Math.abs(cagr(100, 121, 2) - 0.1) < 1e-9);
passed += 1;

assert.throws(() => maxDrawdown([100, Number.NaN, 80]), RangeError);
passed += 1;
assert.throws(() => historicalVaR([0.01, Number.NaN, -0.05], 0.95), RangeError);
passed += 1;

// 33-38: CJS require() & CLI --json
const { createRequire } = await import('node:module');
const req = createRequire(import.meta.url);
const cjs = req('../dist/cjs/index.js');
assert.ok(Math.abs(cjs.cagr(100, 121, 2) - 0.1) < 1e-9);
passed += 1;

const cpXirr = spawnSync(process.execPath, ['dist/cli.js', 'xirr', '-', '--json'], {
  input: JSON.stringify(peJCurve),
  encoding: 'utf8',
});
assert.equal(cpXirr.status, 0);
assert.ok(Math.abs(JSON.parse(cpXirr.stdout).xirr - peIrr) < 1e-9);
passed += 1;

const cpPmt = spawnSync(process.execPath, ['dist/cli.js', 'pmt', '0.005', '36', '45000', '-15000', '--begin', '--json'], {
  encoding: 'utf8',
});
assert.equal(cpPmt.status, 0);
assert.ok(Math.abs(JSON.parse(cpPmt.stdout).pmt - leasePmt) < 1e-9);
passed += 1;

const cpRisk = spawnSync(process.execPath, ['dist/cli.js', 'risk', '-', '--rf', '0.04', '--json'], {
  input: JSON.stringify(rets),
  encoding: 'utf8',
});
assert.equal(cpRisk.status, 0);
assert.equal(JSON.parse(cpRisk.stdout).periods, rets.length);
passed += 1;

const cpDomainErr = spawnSync(process.execPath, ['dist/cli.js', 'xirr', '-', '--json'], {
  input: JSON.stringify([{ date: '2025-01-01', amount: 100 }, { date: '2026-01-01', amount: 200 }]),
  encoding: 'utf8',
});
assert.equal(cpDomainErr.status, 1);
assert.equal(JSON.parse(cpDomainErr.stdout).exitCode, 1);
passed += 1;

const cpBadCmd = spawnSync(process.execPath, ['dist/cli.js', 'unknown', '--json'], { encoding: 'utf8' });
assert.equal(cpBadCmd.status, 2);
assert.equal(JSON.parse(cpBadCmd.stdout).exitCode, 2);
passed += 1;

console.log(JSON.stringify({ corpus: 'cashflow-math', scenarios: 38, passed }, null, 2));
