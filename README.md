# cashflow-math

Zero-dependency TypeScript **Time-Value-of-Money (TVM)** and **Quantitative Portfolio Risk & Return** library — fixing the convergence failures of unmaintained `xirr`, `node-irr`, `financejs`, and `financial` while bringing Python `pyxirr` / `quantstats` portfolio analytics to TypeScript, Node.js, Bun, Deno, and browsers.

## Why `cashflow-math`?

- **Guaranteed-Convergent Safeguarded Newton + Brent-Dekker Root Solver**: Pure Newton-Raphson solvers (`xirr`, `financial`) frequently diverge to `Infinity` or `NaN` when steps cross `rate <= -1.0` ([`nodejs-xirr#21`](https://github.com/RayDeCampo/nodejs-xirr/issues/21), [`financial#29`](https://github.com/lmammino/financial/issues/29)). `cashflow-math` scans a log-spaced bracket grid and falls back automatically to Brent's root-finding algorithm whenever a Newton step leaves the bracket.
- **Exact Annuity-Due (`when: 'begin'`) `rate()` Solver**: Fixes the `-100%` annuity-due bug in [`financial#30`](https://github.com/lmammino/financial/issues/30).
- **Complete Portfolio Risk Suite**: `twrr`, `cagr`, `annualizedVolatility`, `sharpeRatio`, `sortinoRatio` (true downside target semi-deviation), `maxDrawdown` (with peak/trough/recovery indices), `drawdownSeries`, `calmarRatio`, `ulcerIndex`, `historicalVaR`, `historicalCVaR` (Expected Shortfall), and `betaAlpha`.

## License

MIT
