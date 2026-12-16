/**
 * Benchmark and session-calendar helpers.
 * Yahoo's ^NSEI history occasionally skips a trading day that every stock has. The composite
 * benchmark uses NIFTY 50 returns and fills only those gaps with returns of the NIFTY 50 ETF
 * (NIFTYBEES), which tracks the index; the trading calendar is built from all loaded series.
 */
import type { Bar, PriceSeries } from "./eventStudy.ts";

export function compositeBenchmark(index?: PriceSeries, etf?: PriceSeries): PriceSeries | undefined {
  const ix = index && !index.error ? index.bars.filter((b) => b.close) : [];
  const ef = etf && !etf.error ? etf.bars.filter((b) => b.close) : [];
  if (!ix.length) return ef.length ? { symbol: "NIFTY 50", bars: ef, source: "NIFTY 50 ETF (NIFTYBEES) as benchmark proxy" } : undefined;
  if (!ef.length) return { ...index!, symbol: "NIFTY 50" };
  const im = new Map(ix.map((b) => [b.date, b.close as number]));
  const em = new Map(ef.map((b) => [b.date, b.close as number]));
  const dates = [...new Set([...im.keys(), ...em.keys()])].sort().filter((d) => d >= ix[0].date);
  const bars: Bar[] = [];
  let level = im.get(dates[0])!;
  let filled = 0;
  bars.push({ date: dates[0], open: null, close: level, volume: null });
  for (let i = 1; i < dates.length; i++) {
    const a = dates[i - 1], b = dates[i];
    let ret: number | null = null;
    if (im.has(a) && im.has(b)) ret = im.get(b)! / im.get(a)!;
    else if (em.has(a) && em.has(b)) { ret = em.get(b)! / em.get(a)!; filled++; }
    if (ret === null) continue;
    level *= ret;
    bars.push({ date: b, open: null, close: Math.round(level * 100) / 100, volume: null });
  }
  return {
    symbol: "NIFTY 50", bars,
    source: filled ? `NIFTY 50 (^NSEI), ${filled} missing session(s) filled with NIFTYBEES ETF returns` : "NIFTY 50 (^NSEI)",
  };
}

/** Trading sessions = dates on which at least 30% of the series covering that date (span widened by a week) have a bar. */
export function sessionDates(series: (PriceSeries | undefined)[]): string[] {
  const ok = series.filter((s): s is PriceSeries => !!s && !s.error && s.bars.length > 0);
  if (!ok.length) return [];
  const count = new Map<string, number>();
  const shift = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  // widen each span by 7 days so a stray bar at the very edge of one series is not "covered by 1 of 1"
  const spans = ok.map((s) => [shift(s.bars[0].date, -7), shift(s.bars[s.bars.length - 1].date, 7)] as const);
  for (const s of ok) for (const b of s.bars) count.set(b.date, (count.get(b.date) ?? 0) + 1);
  return [...count.entries()].filter(([d, c]) => {
    const covering = spans.filter(([f, l]) => d >= f && d <= l).length;
    return c >= Math.max(1, Math.ceil(0.3 * covering));
  }).map(([d]) => d).sort();
}
