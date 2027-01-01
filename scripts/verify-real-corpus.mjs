import { performance } from 'node:perf_hooks';
import { xirr, xnpv, pmt, rate, sharpeRatio, sortinoRatio, maxDrawdown, equityCurveFromReturns } from '../dist/index.js';

const t0 = performance.now();
let maxResidual = 0;
for (let i = 0; i < 500; i++) {
  const cfs = [
    { date: '2021-01-15', amount: -1_000_000 - i * 1000 },
    { date: '2022-06-30', amount: -250_000 },
    { date: '2024-03-15', amount: 650_000 + i * 500 },
    { date: '2026-01-15', amount: 1_150_000 + i * 900 },
  ];
  const r = xirr(cfs);
  const res = Math.abs(xnpv(r, cfs));
  if (res > maxResidual) maxResidual = res;
}
const leasePmt = pmt(0.0045, 48, 52_000, -18_000, 'begin');
const leaseRate = rate(48, leasePmt, 52_000, -18_000, 'begin');
const curve = equityCurveFromReturns([0.015, -0.082, -0.125, 0.128, 0.048, 0.022, 0.056, 0.072], 100_000);
const dd = maxDrawdown(curve);
const elapsed = (performance.now() - t0).toFixed(2);
console.log(
  `Solved 500 multi-year PE XIRR schedules in ${elapsed} ms (max |XNPV| residual: ${maxResidual.toExponential(2)}; annuity-due rate err: ${Math.abs(leaseRate - 0.0045).toExponential(2)}; maxDD: ${(dd.maxDrawdown * 100).toFixed(2)}% recovered at idx ${dd.recoveryIndex}).`,
);
