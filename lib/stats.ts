/** Descriptive and inferential statistics (report section 10). Pure functions, no dependencies. */

export const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);

export function variance(x: number[]): number {
  if (x.length < 2) return NaN;
  const m = mean(x);
  return x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1);
}
export const sd = (x: number[]) => Math.sqrt(variance(x));

export function quantile(x: number[], q: number): number {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (x: number[]) => quantile(x, 0.5);

// ---------- special functions ----------
function logGamma(z: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/** Regularized lower incomplete gamma P(a, x). */
function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let sum = 1 / a, del = sum, ap = a;
    for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
    return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
  }
  // continued fraction for Q
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}

function betacf(a: number, b: number, x: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-300) d = 1e-300;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function incBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export const chiSqSurvival = (x: number, k: number) => (x <= 0 ? 1 : 1 - gammaP(k / 2, x / 2));
export const fSurvival = (f: number, d1: number, d2: number) => (f <= 0 ? 1 : incBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2));
/** Two-sided p-value for Student t. */
export const tTwoSided = (t: number, df: number) => incBeta(df / (df + t * t), df / 2, 0.5);

// ---------- tests ----------
export interface TestResult { name: string; statistic: number; df: string; p: number; note?: string; effect?: string }

export function oneWayAnova(groups: number[][]): TestResult | null {
  const g = groups.filter((x) => x.length >= 2);
  const N = g.reduce((a, x) => a + x.length, 0);
  const k = g.length;
  if (k < 2 || N - k < 1) return null;
  const grand = mean(g.flat());
  const ssb = g.reduce((a, x) => a + x.length * (mean(x) - grand) ** 2, 0);
  const ssw = g.reduce((a, x) => a + x.reduce((s, v) => s + (v - mean(x)) ** 2, 0), 0);
  const F = ssb / (k - 1) / (ssw / (N - k));
  const eta2 = ssb / (ssb + ssw);
  return { name: "One-way ANOVA (means)", statistic: F, df: `${k - 1}, ${N - k}`, p: fSurvival(F, k - 1, N - k), effect: `eta² = ${eta2.toFixed(3)}` };
}

export function kruskalWallis(groups: number[][]): TestResult | null {
  const g = groups.filter((x) => x.length >= 1);
  const k = g.length;
  const all = g.flatMap((x, gi) => x.map((v) => ({ v, gi })));
  const N = all.length;
  if (k < 2 || N < 3) return null;
  all.sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(N);
  let tieSum = 0;
  for (let i = 0; i < N; ) {
    let j = i;
    while (j + 1 < N && all[j + 1].v === all[i].v) j++;
    const r = (i + j) / 2 + 1;
    for (let t = i; t <= j; t++) ranks[t] = r;
    const tcount = j - i + 1;
    tieSum += tcount ** 3 - tcount;
    i = j + 1;
  }
  const rankSums = new Array(k).fill(0), counts = new Array(k).fill(0);
  all.forEach((o, idx) => { rankSums[o.gi] += ranks[idx]; counts[o.gi]++; });
  let H = (12 / (N * (N + 1))) * rankSums.reduce((a, R, i) => a + (R * R) / counts[i], 0) - 3 * (N + 1);
  const corr = 1 - tieSum / (N ** 3 - N);
  if (corr > 0) H /= corr;
  const eps2 = H / ((N * N - 1) / (N + 1));
  return { name: "Kruskal-Wallis H (distributions)", statistic: H, df: String(k - 1), p: chiSqSurvival(H, k - 1), effect: `epsilon² = ${eps2.toFixed(3)}` };
}

export function welchT(a: number[], b: number[]): { t: number; df: number; p: number } | null {
  if (a.length < 2 || b.length < 2) return null;
  const va = variance(a) / a.length, vb = variance(b) / b.length;
  if (va + vb === 0) return null;
  const t = (mean(a) - mean(b)) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  return { t, df, p: tTwoSided(t, df) };
}

/** 95% CI for a mean using the t distribution (approx. critical value by bisection). */
export function meanCI(x: number[], level = 0.95): [number, number] | null {
  if (x.length < 2) return null;
  const df = x.length - 1;
  let lo = 0, hi = 50;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (tTwoSided(mid, df) > 1 - level) lo = mid; else hi = mid; }
  const half = ((lo + hi) / 2) * (sd(x) / Math.sqrt(x.length));
  return [mean(x) - half, mean(x) + half];
}

/** Simple OLS y = a + b x. */
export function ols(x: number[], y: number[]): { alpha: number; beta: number; r2: number; n: number } | null {
  const n = Math.min(x.length, y.length);
  if (n < 10) return null;
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  if (sxx === 0) return null;
  const beta = sxy / sxx;
  return { alpha: my - beta * mx, beta, r2: syy ? (sxy * sxy) / (sxx * syy) : 0, n };
}
