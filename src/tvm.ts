import { solveRateBounded } from './solver.js';

export interface DatedCashflow {
  amount: number;
  /** ISO date string (`YYYY-MM-DD`) or `Date` object or UTC epoch ms. */
  date: string | Date | number;
}

export type PaymentTiming = 'end' | 'begin';

function assertFiniteNumbers(label: string, nums: readonly number[]): void {
  for (let i = 0; i < nums.length; i++) {
    if (!Number.isFinite(nums[i])) {
      throw new RangeError(`${label} requires finite numbers, got ${nums[i]} at index ${i}`);
    }
  }
}

function toUtcDayMs(d: string | Date | number): number {
  if (typeof d === 'number') {
    if (!Number.isFinite(d)) throw new RangeError(`Invalid numeric date: ${d}`);
    return d;
  }
  if (d instanceof Date) {
    if (!Number.isFinite(d.getTime())) throw new RangeError('Invalid Date instance in cashflow');
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  const trimmed = d.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const day = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, day);
    const check = new Date(ms);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== day) {
      throw new RangeError(`Invalid calendar date '${d}'`);
    }
    return ms;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new RangeError(`Invalid cashflow date '${d}'`);
  }
  return parsed;
}

function assertPositiveAndNegative(amounts: readonly number[]): void {
  let hasPos = false;
  let hasNeg = false;
  for (const a of amounts) {
    if (a > 0) hasPos = true;
    else if (a < 0) hasNeg = true;
  }
  if (!hasPos || !hasNeg) {
    throw new Error('IRR/XIRR requires at least one positive and one negative cashflow.');
  }
}

export function npv(rate: number, values: readonly number[]): number {
  if (!Number.isFinite(rate) || rate <= -1) throw new RangeError(`Discount rate must be finite and > -1, got ${rate}`);
  assertFiniteNumbers('npv values', values);
  let sum = 0;
  for (let t = 0; t < values.length; t++) {
    sum += (values[t] ?? 0) / (1 + rate) ** (t + 1);
  }
  return sum;
}

export function irr(values: readonly number[], guess = 0.1): number {
  if (!Number.isFinite(guess)) throw new RangeError(`irr guess must be finite, got ${guess}`);
  assertFiniteNumbers('irr values', values);
  assertPositiveAndNegative(values);
  const f = (r: number): number => {
    let acc = 0;
    for (let t = 0; t < values.length; t++) {
      acc += (values[t] ?? 0) / (1 + r) ** t;
    }
    return acc;
  };
  const df = (r: number): number => {
    let acc = 0;
    for (let t = 1; t < values.length; t++) {
      acc -= (t * (values[t] ?? 0)) / (1 + r) ** (t + 1);
    }
    return acc;
  };
  return solveRateBounded(f, df, guess);
}

export function mirr(values: readonly number[], financeRate: number, reinvestRate: number): number {
  if (!Number.isFinite(financeRate) || financeRate <= -1) {
    throw new RangeError(`MIRR financeRate must be finite and > -1, got ${financeRate}`);
  }
  if (!Number.isFinite(reinvestRate) || reinvestRate <= -1) {
    throw new RangeError(`MIRR reinvestRate must be finite and > -1, got ${reinvestRate}`);
  }
  assertFiniteNumbers('mirr values', values);
  assertPositiveAndNegative(values);
  const n = values.length - 1;
  if (n < 1) throw new Error('MIRR requires at least 2 periods.');
  let pvNeg = 0;
  let fvPos = 0;
  for (let t = 0; t < values.length; t++) {
    const v = values[t] ?? 0;
    if (v < 0) {
      pvNeg += v / (1 + financeRate) ** t;
    } else if (v > 0) {
      fvPos += v * (1 + reinvestRate) ** (n - t);
    }
  }
  return (-fvPos / pvNeg) ** (1 / n) - 1;
}

/**
 * Exact dated Net Present Value matching Excel `XNPV` (ACT/365.0 day-count basis by default).
 */
export function xnpv(
  rate: number,
  cashflows: readonly DatedCashflow[],
  options: { daysPerYear?: number } = {},
): number {
  const dpy = options.daysPerYear ?? 365;
  if (!Number.isFinite(dpy) || dpy <= 0) throw new RangeError(`XNPV daysPerYear must be finite and > 0, got ${dpy}`);
  if (cashflows.length === 0) return 0;
  if (!Number.isFinite(rate) || rate <= -1) throw new RangeError('XNPV discount rate must be finite and > -1.');
  for (const cf of cashflows) {
    if (!Number.isFinite(cf.amount)) throw new RangeError(`XNPV cashflow amount must be finite, got ${cf.amount}`);
  }
  const basis = options.daysPerYear ?? 365.0;
  const sorted = cashflows
    .map((c) => ({ amount: c.amount, ms: toUtcDayMs(c.date) }))
    .sort((a, b) => a.ms - b.ms);
  const t0 = sorted[0]!.ms;
  let total = 0;
  for (const cf of sorted) {
    const years = (cf.ms - t0) / (86_400_000 * basis);
    total += cf.amount / (1 + rate) ** years;
  }
  return total;
}

/**
 * Guaranteed-convergent dated Internal Rate of Return matching Excel `XIRR`.
 */
export function xirr(
  cashflows: readonly DatedCashflow[],
  options: { guess?: number; daysPerYear?: number } = {},
): number {
  const dpyCheck = options.daysPerYear ?? 365;
  if (!Number.isFinite(dpyCheck) || dpyCheck <= 0) throw new RangeError(`XIRR daysPerYear must be finite and > 0, got ${dpyCheck}`);
  if (cashflows.length < 2) {
    throw new Error('XIRR requires at least 2 dated cashflows.');
  }
  const dayMsList = cashflows.map((c) => {
    if (!Number.isFinite(c.amount)) throw new RangeError(`XIRR cashflow amount must be finite, got ${c.amount}`);
    return toUtcDayMs(c.date);
  });
  if (dayMsList.every((ms) => ms === dayMsList[0])) {
    throw new Error('XIRR requires cashflows spanning at least two distinct dates.');
  }
  assertPositiveAndNegative(cashflows.map((c) => c.amount));
  const basis = options.daysPerYear ?? 365.0;
  const sorted = cashflows
    .map((c) => ({ amount: c.amount, ms: toUtcDayMs(c.date) }))
    .sort((a, b) => a.ms - b.ms);
  const t0 = sorted[0]!.ms;
  const pairs = sorted.map((c) => ({
    amount: c.amount,
    years: (c.ms - t0) / (86_400_000 * basis),
  }));

  const f = (r: number): number => {
    let sum = 0;
    for (const p of pairs) {
      sum += p.amount * (1 + r) ** -p.years;
    }
    return sum;
  };
  const df = (r: number): number => {
    let sum = 0;
    for (const p of pairs) {
      if (p.years !== 0) {
        sum -= p.years * p.amount * (1 + r) ** (-p.years - 1);
      }
    }
    return sum;
  };
  return solveRateBounded(f, df, options.guess ?? 0.1);
}

export function fv(rate: number, nper: number, pmtVal: number, pvVal = 0, when: PaymentTiming = 'end'): number {
  if (!Number.isFinite(rate) || rate <= -1) throw new RangeError(`fv rate must be finite and > -1, got ${rate}`);
  assertFiniteNumbers('fv inputs', [nper, pmtVal, pvVal]);
  const w = when === 'begin' ? 1 : 0;
  if (Math.abs(rate) < 1e-12) {
    return -(pvVal + pmtVal * nper) + 0;
  }
  const factor = (1 + rate) ** nper;
  return -(pvVal * factor + (pmtVal * (1 + rate * w) * (factor - 1)) / rate) + 0;
}

export function pv(rate: number, nper: number, pmtVal: number, fvVal = 0, when: PaymentTiming = 'end'): number {
  if (!Number.isFinite(rate) || rate <= -1) throw new RangeError(`pv rate must be finite and > -1, got ${rate}`);
  assertFiniteNumbers('pv inputs', [nper, pmtVal, fvVal]);
  const w = when === 'begin' ? 1 : 0;
  if (Math.abs(rate) < 1e-12) {
    return -(fvVal + pmtVal * nper) + 0;
  }
  const factor = (1 + rate) ** nper;
  return -(fvVal + (pmtVal * (1 + rate * w) * (factor - 1)) / rate) / factor + 0;
}

export function pmt(rate: number, nper: number, pvVal: number, fvVal = 0, when: PaymentTiming = 'end'): number {
  if (!Number.isFinite(rate) || rate <= -1) throw new RangeError(`pmt rate must be finite and > -1, got ${rate}`);
  if (!Number.isFinite(nper) || nper === 0) throw new RangeError('pmt requires finite non-zero nper.');
  if (!Number.isFinite(pvVal) || !Number.isFinite(fvVal)) throw new RangeError('pmt pvVal and fvVal must be finite.');
  const w = when === 'begin' ? 1 : 0;
  if (Math.abs(rate) < 1e-12) {
    return -(pvVal + fvVal) / nper + 0;
  }
  const factor = (1 + rate) ** nper;
  return (-rate * (fvVal + pvVal * factor)) / ((1 + rate * w) * (factor - 1)) + 0;
}

export function ipmt(
  rate: number,
  per: number,
  nper: number,
  pvVal: number,
  fvVal = 0,
  when: PaymentTiming = 'end',
): number {
  if (!Number.isInteger(per) || !Number.isFinite(nper) || per < 1 || per > nper) throw new RangeError(`Period ${per} must be an integer in [1, ${nper}]`);
  if (when === 'begin' && per === 1) return 0;
  const totalPmt = pmt(rate, nper, pvVal, fvVal, when);
  const balanceBefore =
    when === 'begin'
      ? fv(rate, per - 2, totalPmt, pvVal, 'begin') - totalPmt
      : fv(rate, per - 1, totalPmt, pvVal, 'end');
  return balanceBefore * rate + 0;
}

export function ppmt(
  rate: number,
  per: number,
  nper: number,
  pvVal: number,
  fvVal = 0,
  when: PaymentTiming = 'end',
): number {
  return pmt(rate, nper, pvVal, fvVal, when) - ipmt(rate, per, nper, pvVal, fvVal, when) + 0;
}

/**
 * Solves periodic interest rate (`RATE`) for both ordinary annuities (`when: 'end'`) and
 * annuities-due (`when: 'begin'`) without collapsing to `-100%` (fixes lmammino/financial#30).
 */
export function rate(
  nper: number,
  pmtVal: number,
  pvVal: number,
  fvVal = 0,
  when: PaymentTiming = 'end',
  guess = 0.05,
): number {
  if (!Number.isFinite(nper) || nper <= 0) throw new RangeError('rate requires finite nper > 0');
  if (!Number.isFinite(pmtVal) || !Number.isFinite(pvVal) || !Number.isFinite(fvVal)) throw new RangeError('rate inputs must be finite');
  const w = when === 'begin' ? 1 : 0;

  const f = (r: number): number => {
    if (Math.abs(r) < 1e-9) {
      return pvVal + pmtVal * nper + fvVal;
    }
    const factor = (1 + r) ** nper;
    return pvVal * factor + (pmtVal * (1 + r * w) * (factor - 1)) / r + fvVal;
  };
  const df = (r: number): number => {
    const h = 1e-7;
    return (f(r + h) - f(r - h)) / (2 * h);
  };
  return solveRateBounded(f, df, guess, -0.9999, 100);
}
