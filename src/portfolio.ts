export interface SubPeriodValuation {
  startValue: number;
  endValue: number;
  /** External net cash contribution occurring at start/during sub-period (positive = deposit, negative = withdrawal). */
  netFlow?: number;
}

export interface DrawdownSummary {
  maxDrawdown: number; // positive fraction, e.g. 0.25 for a -25% peak-to-trough drop (or 0 if monotonic up)
  peakIndex: number;
  troughIndex: number;
  recoveryIndex: number | null;
}

function assertFiniteSeries(label: string, values: readonly number[]): void {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      throw new RangeError(`${label} requires finite numbers, got ${values[i]} at index ${i}`);
    }
  }
}

export function mean(values: readonly number[]): number {
  assertFiniteSeries('mean', values);
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function sampleStdDev(values: readonly number[]): number {
  assertFiniteSeries('sampleStdDev', values);
  if (values.length < 2) return 0;
  const m = mean(values);
  let sq = 0;
  for (const v of values) {
    const d = v - m;
    sq += d * d;
  }
  return Math.sqrt(sq / (values.length - 1));
}

/**
 * Time-Weighted Rate of Return (TWRR) chaining sub-periods across external deposits/withdrawals.
 */
export function twrr(periods: readonly SubPeriodValuation[]): number {
  let growth = 1;
  for (const p of periods) {
    const flow = p.netFlow ?? 0;
    const base = p.startValue + flow;
    if (!Number.isFinite(base) || !Number.isFinite(p.endValue) || base <= 0) {
      throw new RangeError('Sub-period startValue + netFlow must be finite and > 0 for TWRR.');
    }
    growth *= p.endValue / base;
  }
  return growth - 1;
}

export function cagr(startValue: number, endValue: number, years: number): number {
  if (!Number.isFinite(startValue) || !Number.isFinite(endValue) || !Number.isFinite(years) || startValue <= 0 || endValue < 0 || years <= 0) {
    throw new RangeError('CAGR requires finite startValue > 0, endValue >= 0, and years > 0.');
  }
  return (endValue / startValue) ** (1 / years) - 1;
}

export function annualizedVolatility(periodicReturns: readonly number[], periodsPerYear = 252): number {
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) throw new RangeError(`periodsPerYear must be finite and > 0, got ${periodsPerYear}`);
  return sampleStdDev(periodicReturns) * Math.sqrt(periodsPerYear);
}

export function sharpeRatio(
  periodicReturns: readonly number[],
  options: { riskFreeRateAnnual?: number; periodsPerYear?: number } = {},
): number {
  assertFiniteSeries('sharpeRatio', periodicReturns);
  if (periodicReturns.length < 2) return 0;
  const ppy = options.periodsPerYear ?? 252;
  const rfAnnual = options.riskFreeRateAnnual ?? 0;
  if (!Number.isFinite(ppy) || ppy <= 0) throw new RangeError(`periodsPerYear must be finite and > 0, got ${ppy}`);
  if (!Number.isFinite(rfAnnual) || rfAnnual <= -1) throw new RangeError(`riskFreeRateAnnual must be finite and > -1, got ${rfAnnual}`);
  const rfPerPeriod = (1 + rfAnnual) ** (1 / ppy) - 1;
  const excess = periodicReturns.map((r) => r - rfPerPeriod);
  const sd = sampleStdDev(excess);
  if (sd === 0) return 0;
  return (mean(excess) / sd) * Math.sqrt(ppy);
}

/**
 * True Sortino Ratio computing downside semi-deviation over ALL periods (`min(0, r - mar)^2 / N`),
 * rather than taking sample stddev of only losing days.
 */
export function sortinoRatio(
  periodicReturns: readonly number[],
  options: { targetReturnAnnual?: number; periodsPerYear?: number } = {},
): number {
  assertFiniteSeries('sortinoRatio', periodicReturns);
  if (periodicReturns.length === 0) return 0;
  const ppy = options.periodsPerYear ?? 252;
  const marAnnual = options.targetReturnAnnual ?? 0;
  if (!Number.isFinite(ppy) || ppy <= 0) throw new RangeError(`periodsPerYear must be finite and > 0, got ${ppy}`);
  if (!Number.isFinite(marAnnual) || marAnnual <= -1) throw new RangeError(`targetReturnAnnual must be finite and > -1, got ${marAnnual}`);
  const mar = (1 + marAnnual) ** (1 / ppy) - 1;
  let downsideSq = 0;
  let excessSum = 0;
  for (const r of periodicReturns) {
    const diff = r - mar;
    excessSum += diff;
    if (diff < 0) downsideSq += diff * diff;
  }
  const tdd = Math.sqrt(downsideSq / periodicReturns.length);
  if (tdd === 0) return 0;
  return ((excessSum / periodicReturns.length) / tdd) * Math.sqrt(ppy);
}

export function equityCurveFromReturns(periodicReturns: readonly number[], initialEquity = 1): number[] {
  if (!Number.isFinite(initialEquity) || initialEquity <= 0) throw new RangeError(`initialEquity must be finite and > 0, got ${initialEquity}`);
  assertFiniteSeries('equityCurveFromReturns', periodicReturns);
  const curve = [initialEquity];
  let eq = initialEquity;
  for (const r of periodicReturns) {
    eq *= 1 + r;
    curve.push(eq);
  }
  return curve;
}

export function drawdownSeries(equityCurve: readonly number[]): number[] {
  assertFiniteSeries('drawdownSeries', equityCurve);
  let peak = -Infinity;
  return equityCurve.map((val) => {
    if (val > peak) peak = val;
    return peak > 0 ? (val - peak) / peak : 0; // <= 0
  });
}

export function maxDrawdown(equityCurve: readonly number[]): DrawdownSummary {
  assertFiniteSeries('maxDrawdown', equityCurve);
  if (equityCurve.length === 0) {
    return { maxDrawdown: 0, peakIndex: 0, troughIndex: 0, recoveryIndex: null };
  }
  let runningPeak = equityCurve[0]!;
  let runningPeakIdx = 0;
  let worstDrop = 0;
  let bestPeakIdx = 0;
  let bestTroughIdx = 0;

  for (let i = 0; i < equityCurve.length; i++) {
    const v = equityCurve[i]!;
    if (v >= runningPeak) {
      runningPeak = v;
      runningPeakIdx = i;
    } else if (runningPeak > 0) {
      const drop = (runningPeak - v) / runningPeak;
      if (drop > worstDrop) {
        worstDrop = drop;
        bestPeakIdx = runningPeakIdx;
        bestTroughIdx = i;
      }
    }
  }

  let recoveryIndex: number | null = null;
  if (worstDrop > 0) {
    const targetPeakVal = equityCurve[bestPeakIdx]!;
    for (let i = bestTroughIdx + 1; i < equityCurve.length; i++) {
      if (equityCurve[i]! >= targetPeakVal) {
        recoveryIndex = i;
        break;
      }
    }
  }

  return {
    maxDrawdown: worstDrop,
    peakIndex: bestPeakIdx,
    troughIndex: bestTroughIdx,
    recoveryIndex,
  };
}

export function calmarRatio(periodicReturns: readonly number[], periodsPerYear = 252): number {
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) throw new RangeError(`periodsPerYear must be finite and > 0, got ${periodsPerYear}`);
  if (periodicReturns.length === 0) return 0;
  const curve = equityCurveFromReturns(periodicReturns, 1);
  const endEq = curve[curve.length - 1]!;
  const years = periodicReturns.length / periodsPerYear;
  const annRet = cagr(1, endEq, years);
  const mdd = maxDrawdown(curve).maxDrawdown;
  return mdd === 0 ? 0 : annRet / mdd;
}

export function ulcerIndex(equityCurve: readonly number[]): number {
  if (equityCurve.length === 0) return 0;
  const dds = drawdownSeries(equityCurve);
  let sumSqPct = 0;
  for (const d of dds) {
    const pct = d * 100;
    sumSqPct += pct * pct;
  }
  return Math.sqrt(sumSqPct / dds.length);
}

/**
 * Historical Value-at-Risk (positive loss fraction at `confidence`, e.g. 0.95 -> 5th percentile loss).
 */
export function historicalVaR(periodicReturns: readonly number[], confidence = 0.95): number {
  assertFiniteSeries('historicalVaR', periodicReturns);
  if (!Number.isFinite(confidence) || confidence <= 0 || confidence >= 1) {
    throw new RangeError(`confidence must be in (0, 1), got ${confidence}`);
  }
  if (periodicReturns.length === 0) return 0;
  const sorted = [...periodicReturns].sort((a, b) => a - b);
  const cutoffIdx = Math.max(0, Math.min(sorted.length - 1, Math.floor((1 - confidence) * sorted.length)));
  return Math.max(0, -(sorted[cutoffIdx] ?? 0));
}

/**
 * Historical Conditional Value-at-Risk / Expected Shortfall (average loss in the worst `1 - confidence` tail).
 */
export function historicalCVaR(periodicReturns: readonly number[], confidence = 0.95): number {
  assertFiniteSeries('historicalCVaR', periodicReturns);
  if (!Number.isFinite(confidence) || confidence <= 0 || confidence >= 1) {
    throw new RangeError(`confidence must be in (0, 1), got ${confidence}`);
  }
  if (periodicReturns.length === 0) return 0;
  const sorted = [...periodicReturns].sort((a, b) => a - b);
  const tailCount = Math.max(1, Math.floor((1 - confidence) * sorted.length));
  const tailMean = mean(sorted.slice(0, tailCount));
  return Math.max(0, -tailMean);
}

export function betaAlpha(
  portfolioReturns: readonly number[],
  benchmarkReturns: readonly number[],
  options: { riskFreeRateAnnual?: number; periodsPerYear?: number } = {},
): { beta: number; alphaAnnual: number } {
  assertFiniteSeries('betaAlpha portfolioReturns', portfolioReturns);
  assertFiniteSeries('betaAlpha benchmarkReturns', benchmarkReturns);
  const n = Math.min(portfolioReturns.length, benchmarkReturns.length);
  if (n < 2) return { beta: 0, alphaAnnual: 0 };
  const ppy = options.periodsPerYear ?? 252;
  const rfAnnual = options.riskFreeRateAnnual ?? 0;
  if (!Number.isFinite(ppy) || ppy <= 0) throw new RangeError(`periodsPerYear must be finite and > 0, got ${ppy}`);
  if (!Number.isFinite(rfAnnual) || rfAnnual <= -1) throw new RangeError(`riskFreeRateAnnual must be finite and > -1, got ${rfAnnual}`);
  const rf = (1 + rfAnnual) ** (1 / ppy) - 1;

  const pEx = portfolioReturns.slice(0, n).map((r) => r - rf);
  const bEx = benchmarkReturns.slice(0, n).map((r) => r - rf);
  const mp = mean(pEx);
  const mb = mean(bEx);

  let cov = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const db = bEx[i]! - mb;
    cov += (pEx[i]! - mp) * db;
    varB += db * db;
  }
  const beta = varB === 0 ? 0 : cov / varB;
  const alphaPeriod = mp - beta * mb;
  return { beta, alphaAnnual: (1 + alphaPeriod) ** ppy - 1 };
}
