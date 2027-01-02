import { brentRoot, solveRateBounded } from './solver.js';
import type { DatedCashflow } from './tvm.js';

export type DayCountConvention = 'ACT/360' | 'ACT/365F' | 'ACT/ACT-ISDA' | '30/360-US';

export interface MultiRootOptions {
  lowerBound?: number;
  upperBound?: number;
  gridSteps?: number;
  tol?: number;
  daysPerYear?: number;
}

export interface MultiRootResult {
  /** Descartes' rule of signs count across ordered cashflows (upper bound on real roots in (-1, +inf)). */
  signChanges: number;
  hasMultipleRoots: boolean;
  roots: number[];
}

export interface BondSpec {
  /** Annual coupon rate as decimal (e.g. `0.05` for a 5% coupon; `0` for a zero-coupon bond). */
  couponRate: number;
  /** Remaining integer coupon periods until maturity (`>= 1`). */
  periods: number;
  /** Redemption par/face value (default `100`). */
  faceValue?: number;
  /** Coupon payments per year (`1` annual, `2` semi-annual [default], `4` quarterly, `12` monthly). */
  frequency?: 1 | 2 | 4 | 12;
}

interface ParsedCalendarDate {
  year: number;
  month: number;
  day: number;
  utcMs: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isEndOfFebruary(year: number, month: number, day: number): boolean {
  if (month !== 2) return false;
  return day === (isLeapYear(year) ? 29 : 28);
}

function parseCalendarDate(d: string | Date | number): ParsedCalendarDate {
  if (typeof d === 'number') {
    if (!Number.isFinite(d)) throw new RangeError(`Invalid numeric date: ${d}`);
    const dt = new Date(d);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const day = dt.getUTCDate();
    return { year: y, month: m, day, utcMs: Date.UTC(y, m - 1, day) };
  }
  if (d instanceof Date) {
    if (!Number.isFinite(d.getTime())) throw new RangeError('Invalid Date instance');
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return { year: y, month: m, day, utcMs: Date.UTC(y, m - 1, day) };
  }
  const trimmed = d.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid ISO calendar date '${d}' (expected YYYY-MM-DD)`);
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(y, m - 1, day);
  const check = new Date(utcMs);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`Invalid calendar date '${d}'`);
  }
  return { year: y, month: m, day, utcMs };
}

/**
 * Counts strict non-zero sign reversals across an ordered cashflow array.
 * Under `u = 1 / (1 + r) > 0`, Descartes' rule bounds the number of real IRR roots in `(-1, +inf)`.
 */
export function countSignChanges(values: readonly number[]): number {
  let prevSign = 0;
  let changes = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) {
      throw new RangeError(`countSignChanges requires finite numbers, got ${v} at index ${i}`);
    }
    if (v === 0) continue;
    const s = v > 0 ? 1 : -1;
    if (prevSign !== 0 && s !== prevSign) {
      changes++;
    }
    prevSign = s;
  }
  return changes;
}

function scanAllRealRoots(
  f: (r: number) => number,
  scaleMag: number,
  options: MultiRootOptions = {},
): number[] {
  const lower = options.lowerBound ?? -0.9999;
  const upper = options.upperBound ?? 100;
  const steps = options.gridSteps ?? 400;
  const tol = options.tol ?? 1e-11;

  if (
    !Number.isFinite(lower) ||
    !Number.isFinite(upper) ||
    lower <= -1 ||
    lower >= upper ||
    !Number.isInteger(steps) ||
    steps < 32 ||
    !Number.isFinite(tol) ||
    tol <= 0
  ) {
    throw new RangeError('Invalid multi-root scan bounds, gridSteps (>= 32), or tol (> 0).');
  }

  // Hybrid grid: dense over (-1, +2] plus log-spaced over (2, upper] using u = ln(1 + r)
  const uMin = Math.log(1 + lower);
  const uMax = Math.log(1 + upper);
  const grid: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = uMin + ((uMax - uMin) * i) / steps;
    grid.push(Math.exp(u) - 1);
  }

  const rawRoots: number[] = [];
  const residualCap = Math.max(1e-6, 1e-7 * scaleMag);

  let prevX = grid[0]!;
  let prevF = f(prevX);
  if (Number.isFinite(prevF) && Math.abs(prevF) <= tol) {
    rawRoots.push(prevX);
  }

  for (let i = 1; i < grid.length; i++) {
    const curX = grid[i]!;
    const curF = f(curX);
    if (!Number.isFinite(curF)) continue;
    if (Math.abs(curF) <= tol) {
      rawRoots.push(curX);
    } else if (Number.isFinite(prevF) && prevF * curF < 0) {
      const r = brentRoot(f, prevX, curX, Math.min(tol, 1e-13));
      if (Math.abs(f(r)) <= residualCap) {
        rawRoots.push(r);
      }
    }
    prevX = curX;
    prevF = curF;
  }

  rawRoots.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const r of rawRoots) {
    const norm = Object.is(r, -0) ? 0 : r;
    if (deduped.length === 0 || Math.abs(norm - deduped[deduped.length - 1]!) > 1e-6) {
      deduped.push(norm);
    }
  }
  return deduped;
}

/**
 * Finds all real periodic IRR roots in `(lowerBound, upperBound]` for non-conventional cashflows
 * (such as mining decommissioning, levered J-curves, or sale-leasebacks with 2+ sign changes).
 */
export function findAllIrrRoots(values: readonly number[], options: MultiRootOptions = {}): MultiRootResult {
  const signChanges = countSignChanges(values);
  if (signChanges === 0) {
    return { signChanges: 0, hasMultipleRoots: false, roots: [] };
  }
  let maxMag = 1;
  for (const v of values) {
    if (Math.abs(v) > maxMag) maxMag = Math.abs(v);
  }
  const f = (r: number): number => {
    let acc = 0;
    for (let t = 0; t < values.length; t++) {
      acc += values[t]! / (1 + r) ** t;
    }
    return acc;
  };
  const roots = scanAllRealRoots(f, maxMag, options);
  return { signChanges, hasMultipleRoots: roots.length > 1, roots };
}

/**
 * Finds all real annualized XIRR roots in `(lowerBound, upperBound]` for dated cashflow series.
 */
export function findAllXirrRoots(
  cashflows: readonly DatedCashflow[],
  options: MultiRootOptions = {},
): MultiRootResult {
  const dpy = options.daysPerYear ?? 365;
  if (!Number.isFinite(dpy) || dpy <= 0) {
    throw new RangeError(`daysPerYear must be finite and > 0, got ${dpy}`);
  }
  if (cashflows.length < 2) {
    throw new Error('findAllXirrRoots requires at least 2 dated cashflows.');
  }

  // Aggregate cashflows falling on the exact same calendar day before counting sign changes
  const byDay = new Map<number, number>();
  let maxMag = 1;
  for (const c of cashflows) {
    if (!Number.isFinite(c.amount)) {
      throw new RangeError(`Cashflow amount must be finite, got ${c.amount}`);
    }
    const parsed = parseCalendarDate(c.date);
    byDay.set(parsed.utcMs, (byDay.get(parsed.utcMs) ?? 0) + c.amount);
    if (Math.abs(c.amount) > maxMag) maxMag = Math.abs(c.amount);
  }
  if (byDay.size < 2) {
    throw new Error('findAllXirrRoots requires cashflows spanning at least two distinct dates.');
  }

  const sorted = Array.from(byDay.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ms, amount]) => ({ ms, amount }));
  const signChanges = countSignChanges(sorted.map((s) => s.amount));
  if (signChanges === 0) {
    return { signChanges: 0, hasMultipleRoots: false, roots: [] };
  }

  const t0 = sorted[0]!.ms;
  const pairs = sorted.map((s) => ({
    amount: s.amount,
    years: (s.ms - t0) / (86_400_000 * dpy),
  }));

  const f = (r: number): number => {
    let sum = 0;
    for (const p of pairs) {
      sum += p.amount * (1 + r) ** -p.years;
    }
    return sum;
  };
  const roots = scanAllRealRoots(f, maxMag, options);
  return { signChanges, hasMultipleRoots: roots.length > 1, roots };
}

/**
 * Computes institutional fixed-income day-count year fractions across
 * `'ACT/360'`, `'ACT/365F'`, `'ACT/ACT-ISDA'` (2006 ISDA §4.16(b)), and `'30/360-US'` (SIFMA Bond Basis).
 */
export function dayCountFraction(
  startDate: string | Date | number,
  endDate: string | Date | number,
  convention: DayCountConvention = 'ACT/365F',
): number {
  const s = parseCalendarDate(startDate);
  const e = parseCalendarDate(endDate);
  if (e.utcMs < s.utcMs) {
    return -dayCountFraction(endDate, startDate, convention);
  }
  if (e.utcMs === s.utcMs) return 0;

  const actualDays = Math.round((e.utcMs - s.utcMs) / 86_400_000);

  switch (convention) {
    case 'ACT/360':
      return actualDays / 360;
    case 'ACT/365F':
      return actualDays / 365;
    case 'ACT/ACT-ISDA': {
      if (s.year === e.year) {
        return actualDays / (isLeapYear(s.year) ? 366 : 365);
      }
      let frac = 0;
      const endOfStartYearMs = Date.UTC(s.year + 1, 0, 1);
      frac += Math.round((endOfStartYearMs - s.utcMs) / 86_400_000) / (isLeapYear(s.year) ? 366 : 365);
      for (let y = s.year + 1; y < e.year; y++) {
        frac += 1;
      }
      const startOfEndYearMs = Date.UTC(e.year, 0, 1);
      frac += Math.round((e.utcMs - startOfEndYearMs) / 86_400_000) / (isLeapYear(e.year) ? 366 : 365);
      return frac;
    }
    case '30/360-US': {
      let d1 = s.day;
      let d2 = e.day;
      const eom1 = isEndOfFebruary(s.year, s.month, s.day);
      const eom2 = isEndOfFebruary(e.year, e.month, e.day);
      if (eom1 && eom2) {
        d2 = 30;
      }
      if (eom1 || d1 === 31) {
        d1 = 30;
      }
      if (d2 === 31 && d1 === 30) {
        d2 = 30;
      }
      return (360 * (e.year - s.year) + 30 * (e.month - s.month) + (d2 - d1)) / 360;
    }
    default:
      throw new RangeError(`Unsupported day-count convention '${String(convention)}'`);
  }
}

function validateBondSpec(spec: BondSpec): { face: number; couponRate: number; periods: number; freq: number } {
  const face = spec.faceValue ?? 100;
  const freq = spec.frequency ?? 2;
  if (!Number.isFinite(face) || face <= 0) {
    throw new RangeError(`Bond faceValue must be finite and > 0, got ${face}`);
  }
  if (!Number.isFinite(spec.couponRate) || spec.couponRate < 0) {
    throw new RangeError(`Bond couponRate must be finite and >= 0, got ${spec.couponRate}`);
  }
  if (!Number.isInteger(spec.periods) || spec.periods < 1) {
    throw new RangeError(`Bond periods must be an integer >= 1, got ${spec.periods}`);
  }
  if (![1, 2, 4, 12].includes(freq)) {
    throw new RangeError(`Bond frequency must be 1, 2, 4, or 12, got ${freq}`);
  }
  return { face, couponRate: spec.couponRate, periods: spec.periods, freq };
}

/**
 * Computes fixed-rate bond present value given annualized Yield to Maturity (`yieldAnnual`).
 */
export function bondPrice(spec: BondSpec, yieldAnnual: number): number {
  const { face, couponRate, periods, freq } = validateBondSpec(spec);
  if (!Number.isFinite(yieldAnnual) || yieldAnnual / freq <= -1) {
    throw new RangeError(`yieldAnnual must be finite with periodic yield > -1, got ${yieldAnnual}`);
  }
  const c = (face * couponRate) / freq;
  const y = yieldAnnual / freq;
  if (Math.abs(y) < 1e-12) {
    return c * periods + face;
  }
  const disc = (1 + y) ** -periods;
  return (c * (1 - disc)) / y + face * disc;
}

/**
 * Solves annualized Yield to Maturity (`YTM`) for a fixed-rate bond given `marketPrice > 0`.
 */
export function bondYtm(spec: BondSpec, marketPrice: number, guess = 0.05): number {
  const { face, couponRate, periods, freq } = validateBondSpec(spec);
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
    throw new RangeError(`Bond marketPrice must be finite and > 0, got ${marketPrice}`);
  }
  if (!Number.isFinite(guess)) {
    throw new RangeError(`bondYtm guess must be finite, got ${guess}`);
  }
  const c = (face * couponRate) / freq;
  const f = (yAnn: number): number => bondPrice(spec, yAnn) - marketPrice;
  const df = (yAnn: number): number => {
    const y = yAnn / freq;
    let dPdy = 0;
    for (let t = 1; t <= periods; t++) {
      const cf = t === periods ? c + face : c;
      dPdy -= (t / freq) * cf * (1 + y) ** -(t + 1);
    }
    return dPdy;
  };
  return solveRateBounded(f, df, guess, -0.99 * freq, 100);
}

/**
 * Computes Macaulay Duration in **years** (`sum((t / freq) * PV(CF_t)) / Price`).
 */
export function macaulayDuration(spec: BondSpec, yieldAnnual: number): number {
  const { face, couponRate, periods, freq } = validateBondSpec(spec);
  const price = bondPrice(spec, yieldAnnual);
  const c = (face * couponRate) / freq;
  const y = yieldAnnual / freq;
  let weightedSum = 0;
  for (let t = 1; t <= periods; t++) {
    const cf = t === periods ? c + face : c;
    const pvCf = cf / (1 + y) ** t;
    weightedSum += (t / freq) * pvCf;
  }
  return weightedSum / price;
}

/**
 * Computes Modified Duration in **years** (`-(1 / P) * dP/dy = MacaulayDuration / (1 + y / freq)`).
 */
export function modifiedDuration(spec: BondSpec, yieldAnnual: number): number {
  const { freq } = validateBondSpec(spec);
  const mac = macaulayDuration(spec, yieldAnnual);
  return mac / (1 + yieldAnnual / freq);
}

/**
 * Computes annual Bond Convexity in **years^2** (`(1 / P) * d^2P / dy^2`),
 * satisfying `dP / P ≈ -ModifiedDuration * dy + 0.5 * Convexity * dy^2`.
 */
export function convexity(spec: BondSpec, yieldAnnual: number): number {
  const { face, couponRate, periods, freq } = validateBondSpec(spec);
  const price = bondPrice(spec, yieldAnnual);
  const c = (face * couponRate) / freq;
  const y = yieldAnnual / freq;
  let acc = 0;
  for (let t = 1; t <= periods; t++) {
    const cf = t === periods ? c + face : c;
    acc += (t * (t + 1) * cf) / ((1 + y) ** (t + 2) * freq * freq);
  }
  return acc / price;
}
