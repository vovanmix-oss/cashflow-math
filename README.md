# cashflow-math

Zero-dependency TypeScript **Time-Value-of-Money** (safeguarded Newton + Brent-Dekker `xirr`, `xnpv`, `irr`, `mirr`, multi-root `findAllIrrRoots`/`findAllXirrRoots`, and ordinary/annuity-due `fv`/`pv`/`pmt`/`ipmt`/`ppmt`/`rate`), **Institutional Fixed-Income** (`ACT/360`, `ACT/365F`, `ACT/ACT-ISDA`, `30/360-US` day-count conventions, `bondPrice`, `bondYtm`, `macaulayDuration`, `modifiedDuration`, `convexity`), and **Quantitative Portfolio Risk Analytics** (`twrr`, `cagr`, `sharpeRatio`, `sortinoRatio`, `calmarRatio`, `maxDrawdown`, `ulcerIndex`, `historicalVaR`, `historicalCVaR`, `betaAlpha`).

## Why `cashflow-math`?

- **Guaranteed Bracketed Root Convergence + Multi-Root Non-Conventional Detection:** Standard JS solvers (`financejs`, `node-irr`) diverge to `NaN`/`-100%` on steep J-curve cashflows and silently return an arbitrary single root on non-monotonic cashflows with multiple sign reversals. `cashflow-math` pairs safeguarded Newton-Raphson with Brent-Dekker bracketing, and `findAllIrrRoots` / `findAllXirrRoots` count Descartes sign reversals and recover every real root in `(-100%, +10,000%]`.
- **Institutional Fixed-Income & Bond Math:** Includes 2006 ISDA `ACT/ACT-ISDA` leap-year splitting and SIFMA `30/360-US` end-of-February conventions alongside `bondPrice`, `bondYtm`, `macaulayDuration`, `modifiedDuration`, and `convexity`.
- **Exact Lease & Annuity-Due Conservation (`when: 'begin'`):** Preserves `ipmt + ppmt === pmt` and zero-balance amortization closure across both ordinary annuities and annuities-due.
- **Strict Finite-Input Hygiene & `--json` CLI:** Rejects `NaN`, `Infinity`, and impossible ISO calendar dates (`2025-02-31`), ships dual ESM + CommonJS builds, and exposes a deterministic `--json` CLI.

## Quick Start

```ts
import { xirr, findAllIrrRoots, dayCountFraction, bondYtm, modifiedDuration, convexity } from 'cashflow-math';

// Non-conventional cashflow with 2 real IRR roots (10% and 20%)
const multi = findAllIrrRoots([-100, 230, -132]);
console.log(multi); // { signChanges: 2, hasMultipleRoots: true, roots: [0.1, 0.2] }

// Semi-annual 5% bond trading at 96.2312 with 10 periods remaining
const spec = { couponRate: 0.05, periods: 10, faceValue: 100, frequency: 2 as const };
const ytm = bondYtm(spec, 96.2312);
console.log(ytm, modifiedDuration(spec, ytm), convexity(spec, ytm));
console.log(dayCountFraction('2024-07-01', '2025-07-01', 'ACT/ACT-ISDA'));
```

```bash
echo '[-100, 230, -132]' | npx cashflow-math roots - --json
npx cashflow-math bond 0.05 10 --price 96.2312 --json
```

## License

MIT
