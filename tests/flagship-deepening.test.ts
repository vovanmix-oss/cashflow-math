import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import {
  bondPrice,
  bondYtm,
  convexity,
  countSignChanges,
  dayCountFraction,
  findAllIrrRoots,
  findAllXirrRoots,
  macaulayDuration,
  modifiedDuration,
} from '../src/index.js';

test('multi-root IRR and XIRR scanner detects Descartes sign changes and recovers all real roots', () => {
  // Classic non-conventional mining decommissioning cashflow: -100 + 230/(1+r) - 132/(1+r)^2 = 0
  // Exact roots at r = 0.10 (10%) and r = 0.20 (20%)
  const cfs = [-100, 230, -132];
  assert.equal(countSignChanges(cfs), 2);
  const res = findAllIrrRoots(cfs);
  assert.equal(res.signChanges, 2);
  assert.equal(res.hasMultipleRoots, true);
  assert.equal(res.roots.length, 2);
  assert.ok(Math.abs(res.roots[0]! - 0.1) < 1e-8);
  assert.ok(Math.abs(res.roots[1]! - 0.2) < 1e-8);

  // Dated equivalent spanning 1 year and 2 years (365-day exact non-leap years)
  const dated = [
    { date: '2025-01-01', amount: -100 },
    { date: '2026-01-01', amount: 230 },
    { date: '2027-01-01', amount: -132 },
  ];
  const xres = findAllXirrRoots(dated);
  assert.equal(xres.signChanges, 2);
  assert.equal(xres.hasMultipleRoots, true);
  assert.equal(xres.roots.length, 2);
  assert.ok(Math.abs(xres.roots[0]! - 0.1) < 1e-7);
  assert.ok(Math.abs(xres.roots[1]! - 0.2) < 1e-7);

  // Zero sign changes returns empty roots cleanly
  assert.deepEqual(findAllIrrRoots([0, 100, 0, 50]), { signChanges: 0, hasMultipleRoots: false, roots: [] });
  assert.deepEqual(
    findAllXirrRoots([
      { date: '2025-01-01', amount: 100 },
      { date: '2026-01-01', amount: 50 },
    ]),
    { signChanges: 0, hasMultipleRoots: false, roots: [] },
  );

  // Validation guards
  assert.throws(() => countSignChanges([1, Number.NaN]), RangeError);
  assert.throws(() => findAllIrrRoots([-100, 110], { lowerBound: -1.5 }), RangeError);
  assert.throws(() => findAllXirrRoots([{ date: '2025-01-01', amount: -100 }]), /at least 2/);
  assert.throws(
    () =>
      findAllXirrRoots([
        { date: '2025-01-01', amount: -100 },
        { date: '2025-01-01', amount: 110 },
      ]),
    /distinct dates/,
  );
  assert.throws(() => findAllXirrRoots(dated, { daysPerYear: 0 }), RangeError);
  assert.throws(() => findAllXirrRoots([{ date: '2025-02-30', amount: -100 }, { date: '2026-01-01', amount: 110 }]), RangeError);
});

test('institutional fixed-income day-count conventions (ACT/360, ACT/365F, ACT/ACT-ISDA, 30/360-US)', () => {
  assert.equal(dayCountFraction('2025-01-01', '2025-01-01', 'ACT/360'), 0);
  assert.equal(dayCountFraction('2025-01-01', '2025-07-01', 'ACT/360'), 181 / 360);
  assert.equal(dayCountFraction('2025-07-01', '2025-01-01', 'ACT/360'), -181 / 360);
  assert.equal(dayCountFraction(new Date('2025-01-01T00:00:00Z'), Date.UTC(2026, 0, 1), 'ACT/365F'), 1);

  // ACT/ACT-ISDA across leap year 2024 -> non-leap year 2025 boundary
  // 2024-07-01 to 2025-01-01 = 184 days / 366; 2025-01-01 to 2025-07-01 = 181 days / 365
  const isdaCross = dayCountFraction('2024-07-01', '2025-07-01', 'ACT/ACT-ISDA');
  assert.ok(Math.abs(isdaCross - (184 / 366 + 181 / 365)) < 1e-12);
  assert.equal(dayCountFraction('2024-01-01', '2024-07-01', 'ACT/ACT-ISDA'), 182 / 366);
  assert.ok(Math.abs(dayCountFraction('2023-07-01', '2025-07-01', 'ACT/ACT-ISDA') - (184 / 365 + 1 + 181 / 365)) < 1e-12);

  // 30/360-US SIFMA end-of-February & 31st day rules
  assert.equal(dayCountFraction('2025-01-31', '2025-03-31', '30/360-US'), 60 / 360);
  assert.equal(dayCountFraction('2025-02-28', '2026-02-28', '30/360-US'), 1);
  assert.equal(dayCountFraction('2024-02-29', '2025-02-28', '30/360-US'), 1);

  assert.throws(() => dayCountFraction('bad-date', '2025-01-01'), RangeError);
  assert.throws(() => dayCountFraction(Number.NaN, '2025-01-01'), RangeError);
  assert.throws(() => dayCountFraction(new Date('invalid'), '2025-01-01'), RangeError);
  assert.throws(() => dayCountFraction('2025-01-01', '2025-02-01', 'BAD' as never), RangeError);
});

test('bond pricing, YTM inversion, Macaulay/Modified duration, and 2nd-order Taylor convexity accuracy', () => {
  // Par bond: 5% coupon, 10 semi-annual periods (5 years), 5% YTM => price === 100
  const spec = { couponRate: 0.05, periods: 10, faceValue: 100, frequency: 2 as const };
  assert.ok(Math.abs(bondPrice(spec, 0.05) - 100) < 1e-10);
  assert.equal(bondPrice(spec, 0), 125);
  assert.ok(Math.abs(bondYtm(spec, 100) - 0.05) < 1e-10);

  // Zero-coupon 5-year bond has exact Macaulay duration === 5.0 years
  const zeroSpec = { couponRate: 0, periods: 10, faceValue: 100, frequency: 2 as const };
  assert.ok(Math.abs(macaulayDuration(zeroSpec, 0.06) - 5.0) < 1e-12);

  // Verify 2nd-order Taylor expansion dP/P ≈ -ModDur * dy + 0.5 * Convexity * dy^2 for 10 bps shock
  const p0 = bondPrice(spec, 0.05);
  const modDur = modifiedDuration(spec, 0.05);
  const conv = convexity(spec, 0.05);
  const dy = 0.001; // +10 bps
  const pActual = bondPrice(spec, 0.05 + dy);
  const approxRelChange = -modDur * dy + 0.5 * conv * dy * dy;
  const actualRelChange = (pActual - p0) / p0;
  assert.ok(Math.abs(actualRelChange - approxRelChange) < 1e-7);

  // Seeded randomized round-trip YTM <-> Price property check (60 trials)
  let seed = 0x51a9_2027;
  const nextRand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let i = 0; i < 60; i++) {
    const couponRate = nextRand() * 0.12;
    const periods = 1 + Math.floor(nextRand() * 40);
    const freq = ([1, 2, 4, 12] as const)[Math.floor(nextRand() * 4)]!;
    const ytmTrue = -0.02 + nextRand() * 0.2;
    const bSpec = { couponRate, periods, faceValue: 1000, frequency: freq };
    const price = bondPrice(bSpec, ytmTrue);
    const solvedYtm = bondYtm(bSpec, price);
    assert.ok(Math.abs(solvedYtm - ytmTrue) < 1e-8);
  }

  assert.throws(() => bondPrice({ couponRate: -0.01, periods: 4 }, 0.05), RangeError);
  assert.throws(() => bondPrice({ couponRate: 0.05, periods: 0 }, 0.05), RangeError);
  assert.throws(() => bondPrice({ couponRate: 0.05, periods: 4, faceValue: 0 }, 0.05), RangeError);
  assert.throws(() => bondPrice({ couponRate: 0.05, periods: 4, frequency: 3 as never }, 0.05), RangeError);
  assert.throws(() => bondPrice(spec, -3), RangeError);
  assert.throws(() => bondYtm(spec, -10), RangeError);
  assert.throws(() => bondYtm(spec, 100, Number.NaN), RangeError);
});

test('CLI roots and bond subcommands emit deterministic JSON', () => {
  const cliPath = join(process.cwd(), 'dist', 'cli.js');
  const rootsOut = JSON.parse(
    execFileSync(process.execPath, [cliPath, 'roots', '-', '--json'], {
      input: JSON.stringify([-100, 230, -132]),
      encoding: 'utf8',
    }),
  );
  assert.equal(rootsOut.hasMultipleRoots, true);
  assert.equal(rootsOut.roots.length, 2);

  const bondOut = JSON.parse(
    execFileSync(process.execPath, [cliPath, 'bond', '0.05', '10', '--price', '96.2312', '--json'], {
      encoding: 'utf8',
    }),
  );
  assert.ok(bondOut.ytm > 0.05);
  assert.ok(bondOut.macaulayDuration > 4 && bondOut.macaulayDuration < 5);
});
