#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import {
  type DatedCashflow,
  annualizedVolatility,
  calmarRatio,
  equityCurveFromReturns,
  historicalCVaR,
  historicalVaR,
  maxDrawdown,
  pmt,
  rate,
  sharpeRatio,
  sortinoRatio,
  ulcerIndex,
  xirr,
  xnpv,
} from './index.js';

function printHelp(): void {
  process.stdout.write(
    [
      'cashflow-math — Zero-dependency TVM & quantitative portfolio analytics CLI',
      '',
      'Usage:',
      '  cashflow-math xirr [file|-] [--json]                  (JSON array of {date, amount})',
      '  cashflow-math xnpv <rate> [file|-] [--json]',
      '  cashflow-math pmt <rate> <nper> <pv> [fv] [--begin] [--json]',
      '  cashflow-math rate <nper> <pmt> <pv> [fv] [--begin] [--json]',
      '  cashflow-math risk [file|-] [--rf <rate>] [--ppy <n>] [--json] (JSON array of periodic returns)',
      '',
      'Exit codes: 0 = ok, 1 = math/domain error (no root / invalid domain), 2 = usage or I/O error.',
    ].join('\n') + '\n',
  );
}

function emitError(msg: string, jsonMode: boolean, exitCode = 2): never {
  if (jsonMode) {
    process.stdout.write(JSON.stringify({ error: msg, exitCode }, null, 2) + '\n');
  } else {
    process.stderr.write(`cashflow-math error: ${msg}\n`);
  }
  process.exit(exitCode);
}

function readJsonInput(fileArg: string | undefined, jsonMode: boolean): unknown {
  try {
    const raw = fileArg && fileArg !== '-' ? readFileSync(fileArg, 'utf8') : readFileSync(0, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    emitError(`failed to parse JSON input: ${err instanceof Error ? err.message : String(err)}`, jsonMode, 2);
  }
}

function main(): void {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 0 || rawArgs.includes('-h') || rawArgs.includes('--help')) {
    printHelp();
    process.exit(0);
  }
  const jsonMode = rawArgs.includes('--json');
  const beginMode = rawArgs.includes('--begin');
  let rf = 0;
  let ppy = 252;
  const positional: string[] = [];

  for (let i = 0; i < rawArgs.length; i += 1) {
    const a = rawArgs[i]!;
    if (a === '--json' || a === '--begin') continue;
    if (a === '--rf') {
      rf = Number(rawArgs[++i]);
    } else if (a === '--ppy') {
      ppy = Number(rawArgs[++i]);
    } else {
      positional.push(a);
    }
  }

  const cmd = positional[0];
  try {
    if (cmd === 'xirr') {
      const cfs = readJsonInput(positional[1], jsonMode) as DatedCashflow[];
      if (!Array.isArray(cfs)) emitError('expected JSON array of {date, amount}', jsonMode, 2);
      const r = xirr(cfs);
      const residual = xnpv(r, cfs);
      const res = { xirr: r, residualXnpv: residual, cashflows: cfs.length };
      if (jsonMode) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      else process.stdout.write(`xirr=${r.toFixed(8)} residual=${residual.toExponential(3)}\n`);
      return;
    }

    if (cmd === 'xnpv') {
      if (positional.length < 2) emitError('usage: cashflow-math xnpv <rate> [file|-]', jsonMode, 2);
      const disc = Number(positional[1]);
      const cfs = readJsonInput(positional[2], jsonMode) as DatedCashflow[];
      if (!Array.isArray(cfs)) emitError('expected JSON array of {date, amount}', jsonMode, 2);
      const val = xnpv(disc, cfs);
      if (jsonMode) process.stdout.write(JSON.stringify({ rate: disc, xnpv: val }, null, 2) + '\n');
      else process.stdout.write(`${val}\n`);
      return;
    }

    if (cmd === 'pmt') {
      if (positional.length < 4) emitError('usage: cashflow-math pmt <rate> <nper> <pv> [fv]', jsonMode, 2);
      const r = Number(positional[1]);
      const nper = Number(positional[2]);
      const pvVal = Number(positional[3]);
      const fvVal = positional[4] !== undefined ? Number(positional[4]) : 0;
      const payment = pmt(r, nper, pvVal, fvVal, beginMode ? 'begin' : 'end');
      if (jsonMode) process.stdout.write(JSON.stringify({ pmt: payment, when: beginMode ? 'begin' : 'end' }, null, 2) + '\n');
      else process.stdout.write(`${payment}\n`);
      return;
    }

    if (cmd === 'rate') {
      if (positional.length < 4) emitError('usage: cashflow-math rate <nper> <pmt> <pv> [fv]', jsonMode, 2);
      const nper = Number(positional[1]);
      const pmtVal = Number(positional[2]);
      const pvVal = Number(positional[3]);
      const fvVal = positional[4] !== undefined ? Number(positional[4]) : 0;
      const solved = rate(nper, pmtVal, pvVal, fvVal, beginMode ? 'begin' : 'end');
      if (jsonMode) process.stdout.write(JSON.stringify({ rate: solved, when: beginMode ? 'begin' : 'end' }, null, 2) + '\n');
      else process.stdout.write(`${solved}\n`);
      return;
    }

    if (cmd === 'risk') {
      const rets = readJsonInput(positional[1], jsonMode) as number[];
      if (!Array.isArray(rets)) emitError('expected JSON array of periodic returns', jsonMode, 2);
      const curve = equityCurveFromReturns(rets, 1);
      const dd = maxDrawdown(curve);
      const metrics = {
        periods: rets.length,
        annualizedVolatility: annualizedVolatility(rets, ppy),
        sharpeRatio: sharpeRatio(rets, { riskFreeRateAnnual: rf, periodsPerYear: ppy }),
        sortinoRatio: sortinoRatio(rets, { targetReturnAnnual: rf, periodsPerYear: ppy }),
        calmarRatio: calmarRatio(rets, ppy),
        maxDrawdown: dd.maxDrawdown,
        peakIndex: dd.peakIndex,
        troughIndex: dd.troughIndex,
        recoveryIndex: dd.recoveryIndex,
        ulcerIndex: ulcerIndex(curve),
        historicalVaR95: historicalVaR(rets, 0.95),
        historicalCVaR95: historicalCVaR(rets, 0.95),
      };
      if (jsonMode) process.stdout.write(JSON.stringify(metrics, null, 2) + '\n');
      else process.stdout.write(`sharpe=${metrics.sharpeRatio.toFixed(4)} mdd=${metrics.maxDrawdown.toFixed(4)}\n`);
      return;
    }

    emitError(`unknown command '${cmd ?? ''}'`, jsonMode, 2);
  } catch (err) {
    emitError(err instanceof Error ? err.message : String(err), jsonMode, 1);
  }
}

main();
