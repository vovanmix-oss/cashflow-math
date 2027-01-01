# cashflow-math

Zero-dependency TypeScript **Time-Value-of-Money (TVM)** and **Quantitative Portfolio Risk & Return** library for **Node.js 18+, Bun, Deno, Cloudflare Workers, and browsers**.

## Why `cashflow-math`?

- **Guaranteed-Convergent Safeguarded Newton + Brent-Dekker Root Solver:** Pure Newton-Raphson solvers (`xirr`, `financial`) diverge to `Infinity` or `NaN` when tangent steps cross `rate <= -1.0` on steep venture losses or multi-year J-curve funds. `cashflow-math` brackets roots across a log-spaced grid and falls back automatically to Brent's method whenever a Newton step exits the bracket.
- **Exact Ordinary & Annuity-Due (`when: 'begin'`) `rate()` / `pmt()` / `ipmt()` / `ppmt()`:** Solves lease and mortgage schedules without collapsing to `-100%` on `when: 'begin'`.
- **Complete Quantitative Portfolio Risk Suite:** `twrr`, `cagr`, `annualizedVolatility`, `sharpeRatio`, `sortinoRatio` (true full-series target downside semi-deviation), `equityCurveFromReturns`, `drawdownSeries`, `maxDrawdown` (with `peakIndex`, `troughIndex`, and `recoveryIndex`), `calmarRatio`, `ulcerIndex`, `historicalVaR`, `historicalCVaR` (Expected Shortfall), and `betaAlpha`.
- **Strict Domain & `NaN` Guards:** Rejects `NaN`, `Infinity`, `rate <= -1`, `daysPerYear <= 0`, `periodsPerYear <= 0`, and out-of-range VaR confidence levels with deterministic `RangeError`s.

## Quickstart

```ts
import {
  xirr,
  xnpv,
  pmt,
  rate,
  equityCurveFromReturns,
  maxDrawdown,
  sharpeRatio,
  sortinoRatio,
  historicalCVaR,
} from 'cashflow-math';

// 1. Dated Private-Equity / Portfolio XIRR (ACT/365.0 matching Excel XIRR)
const cashflows = [
  { date: '2021-01-15', amount: -2_500_000 },
  { date: '2022-06-30', amount: -1_000_000 },
  { date: '2024-09-15', amount: 1_850_000 },
  { date: '2026-01-15', amount: 3_400_000 },
];
const annualizedIrr = xirr(cashflows); // ~0.1095 (10.95%)
const residual = xnpv(annualizedIrr, cashflows); // ~0.000000000

// 2. Lease & Mortgage TVM (including annuity-due `when: 'begin'`)
const monthlyLease = pmt(0.0045, 48, 52_000, -18_000, 'begin');
const impliedMonthlyRate = rate(48, monthlyLease, 52_000, -18_000, 'begin'); // 0.0045

// 3. Portfolio Risk & Drawdown Recovery
const dailyReturns = [0.012, -0.018, 0.009, -0.025, 0.019, 0.014];
const curve = equityCurveFromReturns(dailyReturns, 100_000);
const dd = maxDrawdown(curve); // { maxDrawdown, peakIndex, troughIndex, recoveryIndex }
const sharpe = sharpeRatio(dailyReturns, { riskFreeRateAnnual: 0.045, periodsPerYear: 252 });
const sortino = sortinoRatio(dailyReturns, { targetReturnAnnual: 0.045, periodsPerYear: 252 });
const cvar95 = historicalCVaR(dailyReturns, 0.95);
```

## Real-World Benchmark & Reference Verification

Reproduce the 500-fund PE J-curve `XIRR`/`XNPV` residual benchmark, 360-month mortgage principal conservation check, and crash-recovery drawdown verification locally:

```bash
npm run build && npm run verify:real
```

## License

MIT
