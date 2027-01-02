/**
 * Brent-Dekker bracketed root solver on [a, b] where f(a) and f(b) have opposite signs.
 * Guaranteed superlinear convergence without ever stepping outside [a, b].
 */
export function brentRoot(
  f: (x: number) => number,
  aInit: number,
  bInit: number,
  tol = 1e-11,
  maxIter = 150,
): number {
  let a = aInit;
  let b = bInit;
  let fa = f(a);
  let fb = f(b);
  if (Math.abs(fa) <= tol) return a;
  if (Math.abs(fb) <= tol) return b;
  if (fa * fb > 0) {
    throw new Error(`Root not bracketed on [${a}, ${b}] (f(a)=${fa}, f(b)=${fb})`);
  }

  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;

  for (let iter = 0; iter < maxIter; iter++) {
    if (fb * fc > 0) {
      c = a;
      fc = fa;
      d = b - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }

    const tolAct = 2 * Number.EPSILON * Math.abs(b) + 0.5 * tol;
    const xm = 0.5 * (c - b);
    if (Math.abs(xm) <= tolAct || fb === 0) {
      return b;
    }

    if (Math.abs(e) >= tolAct && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        q = fa / fc;
        const r = fb / fc;
        p = s * (2 * xm * q * (q - r) - (b - a) * (r - 1));
        q = (q - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      const min1 = 3 * xm * q - Math.abs(tolAct * q);
      const min2 = Math.abs(e * q);
      if (2 * p < (min1 < min2 ? min1 : min2)) {
        e = d;
        d = p / q;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }

    a = b;
    fa = fb;
    if (Math.abs(d) > tolAct) {
      b += d;
    } else {
      b += xm >= 0 ? tolAct : -tolAct;
    }
    fb = f(b);
  }
  return b;
}

/**
 * Safeguarded Newton-Raphson solver bounded strictly to `(lowerBound, upperBound]`,
 * automatically scanning a dense bracket grid and delegating to `brentRoot` if Newton diverges.
 */
export function solveRateBounded(
  f: (r: number) => number,
  df: (r: number) => number,
  guess = 0.1,
  lowerBound = -0.999999,
  upperBound = 10_000,
  tol = 1e-10,
): number {
  if (!Number.isFinite(guess) || !Number.isFinite(lowerBound) || !Number.isFinite(upperBound) || !Number.isFinite(tol) || tol <= 0 || lowerBound >= upperBound) {
    throw new RangeError('solveRateBounded requires finite bounds (lowerBound < upperBound), finite guess, and tol > 0.');
  }
  // Fast safeguarded Newton try from caller's guess
  let x = Math.min(upperBound, Math.max(lowerBound + 1e-6, guess));
  for (let i = 0; i < 40; i++) {
    const fx = f(x);
    if (!Number.isFinite(fx)) break;
    if (Math.abs(fx) < tol) return x;
    const dfx = df(x);
    if (!Number.isFinite(dfx) || Math.abs(dfx) < 1e-15) break;
    const next = x - fx / dfx;
    if (next <= lowerBound || next > upperBound) break;
    if (Math.abs(next - x) < tol) {
      const fNext = f(next);
      if (Number.isFinite(fNext) && (Math.abs(fNext) <= Math.max(tol * 1000, 1e-7) || fx * fNext <= 0)) {
        return next;
      }
      break;
    }
    x = next;
  }

  // Deterministic grid scan for sign-change bracket closest to guess (or smallest positive root)
  const grid = [
    -0.9999, -0.999, -0.99, -0.95, -0.9, -0.8, -0.7, -0.6, -0.5, -0.4, -0.3, -0.2, -0.1, -0.05, -0.01,
    0.0, 0.01, 0.03, 0.05, 0.08, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 25.0,
    50.0, 100.0, 500.0, 2000.0, upperBound,
  ].filter((g) => g > lowerBound && g <= upperBound);

  const brackets: [number, number][] = [];
  let prevX = grid[0]!;
  let prevF = f(prevX);
  if (Math.abs(prevF) <= tol) return prevX;

  for (let i = 1; i < grid.length; i++) {
    const curX = grid[i]!;
    const curF = f(curX);
    if (Number.isFinite(curF)) {
      if (Math.abs(curF) <= tol) return curX;
      if (Number.isFinite(prevF) && prevF * curF < 0) {
        brackets.push([prevX, curX]);
      }
      prevX = curX;
      prevF = curF;
    }
  }

  if (brackets.length === 0) {
    throw new Error('No real rate root found on (-100%, +1,000,000%] for cashflow series.');
  }

  // Pick bracket closest to initial guess
  brackets.sort((b1, b2) => {
    const m1 = 0.5 * (b1[0] + b1[1]);
    const m2 = 0.5 * (b2[0] + b2[1]);
    return Math.abs(m1 - guess) - Math.abs(m2 - guess);
  });
  const chosen = brackets[0]!;
  return brentRoot(f, chosen[0], chosen[1], Math.min(tol, 1e-14));
}
