/**
 * Market-reaction methodology (report section 9, appendix B).
 *
 * Window (daily data): baseline = close of the last trading session BEFORE the
 * reaction session; reaction session = first session whose prices can reflect the
 * filing (same day for pre/during-market, next eligible session for post-market,
 * weekend and holiday filings).
 *
 *  Raw return (%)          = (P1 / P0 - 1) x 100
 *  Opening gap (%)         = (Open_R / P0 - 1) x 100
 *  Market-adjusted AR (pp) = stock return - NIFTY 50 return (same window)
 *  Market-model AR (pp)    = R_i - (alpha + beta x R_m), OLS on 120 sessions ending 10 sessions before the event
 *  CAR[0,+k]               = sum of daily market-adjusted ARs over sessions 0..k
 *  Abnormal volume (x)     = volume on reaction session / mean volume of the 20 prior sessions
 *
 * Missing inputs stay missing ("Pending" / "Not calculated"), never zero.
 */
import { ols, mean } from "./stats.ts";

export interface Bar { date: string; open: number | null; high?: number | null; low?: number | null; close: number | null; volume: number | null }
export interface PriceSeries { symbol: string; currency?: string; bars: Bar[]; source: string; error?: string }

export type Impact = "High" | "Medium" | "Low" | "Pending" | "Not calculated";

export interface StudyResult {
  status: "Complete" | "Pending" | "Not calculated";
  reason?: string;
  baselineDate?: string;
  reactionDate?: string;
  preClose?: number;
  postClose?: number;
  reactionOpen?: number | null;
  move?: number;
  rawReturn?: number;
  gapReturn?: number | null;
  benchReturn?: number | null;
  marketAdjAR?: number | null;
  marketModelAR?: number | null;
  alpha?: number;
  beta?: number;
  car01?: number | null;
  car05?: number | null;
  volumeRatio?: number | null;
  impact: Impact;
  impactRule: string;
}

export const IMPACT_RULE =
  "High: |abnormal return| >= 3pp, or >= 2pp with volume >= 2x normal. Medium: |AR| >= 1.5pp or volume >= 1.5x. Low: otherwise. AR = market-adjusted vs NIFTY 50 (raw return if benchmark unavailable). Labels are a review-priority aid, not a recommendation.";

export function classifyImpact(ar: number | null | undefined, volRatio: number | null | undefined): Impact {
  if (ar === null || ar === undefined || Number.isNaN(ar)) return "Not calculated";
  const a = Math.abs(ar), v = volRatio ?? 0;
  if (a >= 3 || (a >= 2 && v >= 2)) return "High";
  if (a >= 1.5 || v >= 1.5) return "Medium";
  return "Low";
}

const pct = (p1: number, p0: number) => (p1 / p0 - 1) * 100;

function cleanBars(bars: Bar[]): Bar[] {
  return bars.filter((b) => b.close !== null && Number.isFinite(b.close) && (b.close as number) > 0);
}

export function computeStudy(reactionSession: string | null, stock: PriceSeries | undefined, bench: PriceSeries | undefined): StudyResult {
  const none = (status: StudyResult["status"], reason: string): StudyResult => ({
    status, reason, impact: status === "Pending" ? "Pending" : "Not calculated", impactRule: IMPACT_RULE,
  });
  if (!reactionSession) return none("Not calculated", "No valid timestamp / reaction session");
  if (!stock || stock.error || !stock.bars.length) return none("Not calculated", stock?.error ?? "No price data for symbol");

  const bars = cleanBars(stock.bars);
  const R = bars.findIndex((b) => b.date >= reactionSession);
  if (R === -1) return none("Pending", `Reaction-session (${reactionSession}) close not yet available`);
  if (R === 0) return none("Not calculated", "No baseline close before the reaction session in the loaded history");

  const base = bars[R - 1], react = bars[R];
  const gapDays = (Date.parse(react.date) - Date.parse(reactionSession)) / 86400000;
  const P0 = base.close as number, P1 = react.close as number;
  const rawReturn = pct(P1, P0);
  const gapReturn = react.open ? pct(react.open, P0) : null;

  // benchmark
  const bMap = new Map((bench?.bars ?? []).filter((b) => b.close).map((b) => [b.date, b.close as number]));
  const b0 = bMap.get(base.date), b1 = bMap.get(react.date);
  const benchReturn = b0 && b1 ? pct(b1, b0) : null;
  const marketAdjAR = benchReturn === null ? null : rawReturn - benchReturn;

  // daily returns aligned with benchmark
  const daily = (i: number) => {
    if (i < 1 || i >= bars.length) return null;
    const s = pct(bars[i].close as number, bars[i - 1].close as number);
    const m0 = bMap.get(bars[i - 1].date), m1 = bMap.get(bars[i].date);
    return { s, m: m0 && m1 ? pct(m1, m0) : null };
  };

  // market model, estimation window [R-130, R-11]
  let marketModelAR: number | null = null, alpha: number | undefined, beta: number | undefined;
  const xs: number[] = [], ys: number[] = [];
  for (let i = Math.max(1, R - 130); i <= R - 11; i++) {
    const d = daily(i);
    if (d && d.m !== null) { xs.push(d.m); ys.push(d.s); }
  }
  const fit = xs.length >= 60 ? ols(xs, ys) : null;
  if (fit && benchReturn !== null) {
    alpha = fit.alpha; beta = fit.beta;
    marketModelAR = rawReturn - (fit.alpha + fit.beta * benchReturn);
  }

  const car = (k: number) => {
    let sum = 0;
    for (let j = 0; j <= k; j++) {
      const d = daily(R + j);
      if (!d || d.m === null) return null;
      sum += d.s - d.m;
    }
    return sum;
  };

  const vols = bars.slice(Math.max(0, R - 21), R - 1).map((b) => b.volume).filter((v): v is number => !!v);
  const volumeRatio = react.volume && vols.length >= 10 ? react.volume / mean(vols) : null;

  const ar = marketAdjAR ?? rawReturn;
  return {
    status: "Complete",
    reason: gapDays > 5 ? `First available price is ${Math.round(gapDays)} days after the mapped session (possible suspension)` : undefined,
    baselineDate: base.date,
    reactionDate: react.date,
    preClose: P0,
    postClose: P1,
    reactionOpen: react.open,
    move: P1 - P0,
    rawReturn,
    gapReturn,
    benchReturn,
    marketAdjAR,
    marketModelAR,
    alpha, beta,
    car01: car(1),
    car05: car(5),
    volumeRatio,
    impact: classifyImpact(ar, volumeRatio),
    impactRule: IMPACT_RULE,
  };
}

export interface ArPoint { k: number; date: string; ar: number; car: number }

/**
 * Daily market-adjusted abnormal returns for sessions k = -pre..+post around the
 * reaction session (k = 0), with CAR cumulated from k = -pre. Stops at the first
 * missing benchmark observation; never fills gaps with zero.
 */
export function arPath(reactionSession: string | null, stock: PriceSeries | undefined, bench: PriceSeries | undefined, pre = 5, post = 10): ArPoint[] {
  if (!reactionSession || !stock || stock.error || !bench) return [];
  const bars = cleanBars(stock.bars);
  const R = bars.findIndex((b) => b.date >= reactionSession);
  if (R < 1) return [];
  const bMap = new Map(bench.bars.filter((b) => b.close).map((b) => [b.date, b.close as number]));
  const out: ArPoint[] = [];
  let car = 0;
  for (let k = -pre; k <= post; k++) {
    const i = R + k;
    if (i < 1) continue;
    if (i >= bars.length) break;
    const m0 = bMap.get(bars[i - 1].date), m1 = bMap.get(bars[i].date);
    if (!m0 || !m1) break;
    const ar = pct(bars[i].close as number, bars[i - 1].close as number) - pct(m1, m0);
    car += ar;
    out.push({ k, date: bars[i].date, ar, car });
  }
  return out;
}
