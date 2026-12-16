// Test cases from report section 11.2. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTiming, parseTimestamp, mapSession, TradingCalendar, toIst } from "../lib/calendar.ts";
import { normaliseFilings, upsertFilings, validateSourceColumns, type Filing } from "../lib/ingestion.ts";
import { computeStudy, classifyImpact, type PriceSeries } from "../lib/eventStudy.ts";
import { kruskalWallis, oneWayAnova, welchT, chiSqSurvival } from "../lib/stats.ts";
import { sha256Hex } from "../lib/sha256.ts";
import { buildDemo } from "../lib/demo.ts";

const ts = (s: string) => parseTimestamp(s);

test("timing boundaries", () => {
  assert.equal(classifyTiming(ts("2026-10-14 09:14:59")), "Pre-market");
  assert.equal(classifyTiming(ts("2026-10-14 09:15:00")), "During-market");
  assert.equal(classifyTiming(ts("2026-10-14 15:30:00")), "During-market");
  assert.equal(classifyTiming(ts("2026-10-14 15:30:01")), "Post-market");
  assert.equal(classifyTiming(ts("")), "Unknown");
  assert.equal(classifyTiming(ts("not a date")), "Unknown");
});

test("timezone conversion to IST", () => {
  assert.equal(toIst(ts("2026-10-23T10:00:00Z")!).iso, "2026-10-23T15:30:00+05:30");
  assert.equal(toIst(ts("2026-10-23T08:00:00-04:00")!).iso, "2026-10-23T17:30:00+05:30");
  assert.equal(toIst(ts("16-Oct-2026 10:56:12")!).iso, "2026-10-16T10:56:12+05:30");
  assert.equal(parseTimestamp("2026-02-31 10:00"), null);
});

test("calendar mapping: Friday post-market, Sunday, holiday", () => {
  const cal = new TradingCalendar();
  const fri = mapSession(ts("2026-10-16 16:42:00"), cal); // Friday
  assert.equal(fri.sessionState, "Post-market");
  assert.equal(fri.reactionSession, "2026-10-19");
  const sun = mapSession(ts("2026-10-18 11:00:00"), cal);
  assert.equal(sun.bucket, "During-market"); // clock-only limitation (example D)
  assert.equal(sun.sessionState, "Non-trading day");
  assert.equal(sun.reactionSession, "2026-10-19");
  const hol = mapSession(ts("2026-10-02 10:00:00"), cal); // Gandhi Jayanti (Fri)
  assert.equal(hol.sessionState, "Non-trading day");
  assert.equal(hol.reactionSession, "2026-10-05");
  const pre = mapSession(ts("2026-10-14 08:45:00"), cal);
  assert.equal(pre.reactionSession, "2026-10-14");
  assert.equal(mapSession(ts("2026-10-14 09:13:00"), cal).boundaryReview, true);
});

test("schema check and validation", () => {
  assert.deepEqual(validateSourceColumns(["Symbol", "company_name", "subject"]), ["announcement_time", "source_url"]);
  const res = normaliseFilings([
    { symbol: " reliance ", company_name: "RIL", announcement_time: "2026-10-16 08:40", subject: "Results", source_url: "https://x.com/1" },
    { symbol: "TCS", company_name: "TCS", announcement_time: "2026-10-16 08:40", subject: "Results", source_url: "ftp://x" },
    { symbol: "RELIANCE", company_name: "RIL", announcement_time: "2026-10-16 08:40", subject: "Results", source_url: "https://x.com/1" },
  ]);
  assert.equal(res.rows[0].symbol, "RELIANCE");
  assert.equal(res.rows[0].is_valid, true);
  assert.equal(res.rows[1].is_valid, false);
  assert.equal(res.rows[2].duplicate_in_upload, true);
  assert.equal(res.rows[2].announcement_id, res.rows[0].announcement_id);
  const store: Record<string, Filing> = {};
  assert.deepEqual(upsertFilings(store, res.rows, "B1"), { inserted: 1, updated: 0 });
  assert.deepEqual(upsertFilings(store, res.rows.slice(0, 1), "B2"), { inserted: 0, updated: 1 });
  assert.equal(Object.keys(store).length, 1);
});

test("sha256", () => {
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

const series = (closes: [string, number][]): PriceSeries => ({ symbol: "X", source: "test", bars: closes.map(([date, close]) => ({ date, open: close, close, volume: 100 })) });

test("return calculation, benchmark adjustment, missing data", () => {
  const stock = series([["2026-10-15", 200], ["2026-10-16", 214], ["2026-10-19", 220]]);
  const bench = series([["2026-10-15", 100], ["2026-10-16", 103], ["2026-10-19", 103]]);
  const r = computeStudy("2026-10-16", stock, bench);
  assert.equal(r.status, "Complete");
  assert.equal(r.preClose, 200);
  assert.ok(Math.abs(r.rawReturn! - 7) < 1e-9);
  assert.ok(Math.abs(r.marketAdjAR! - 4) < 1e-9);
  const pending = computeStudy("2026-10-20", stock, bench);
  assert.equal(pending.status, "Pending");
  assert.equal(pending.rawReturn, undefined); // never zero
  assert.equal(computeStudy("2026-10-16", undefined, bench).impact, "Not calculated");
  assert.equal(classifyImpact(3.1, 1), "High");
  assert.equal(classifyImpact(-2.1, 2.2), "High");
  assert.equal(classifyImpact(1.6, 1), "Medium");
  assert.equal(classifyImpact(0.5, 1), "Low");
});

test("statistics", () => {
  assert.ok(Math.abs(chiSqSurvival(5.991, 2) - 0.05) < 1e-3);
  const a = [1, 2, 3, 4, 5], b = [6, 7, 8, 9, 10], c = [2, 3, 4, 5, 6];
  const kw = kruskalWallis([a, b, c])!;
  assert.ok(kw.p < 0.05);
  const an = oneWayAnova([a, b, c])!;
  assert.ok(Math.abs(an.statistic - 14) < 1e-9);
  const t = welchT(a, b)!;
  assert.ok(Math.abs(t.t + 5) < 1e-9);
  assert.ok(Math.abs(t.p - 0.00106) < 1e-4);
});

test("demo dataset builds and studies complete", () => {
  const d = buildDemo(Date.parse("2026-12-16T12:00:00Z"));
  assert.ok(d.filings.length > 20);
  const done = d.filings.map((f) => computeStudy(f.reaction_session, d.prices[f.symbol], d.bench)).filter((s) => s.status === "Complete");
  assert.ok(done.length > 15);
  assert.ok(done.every((s) => s.marketModelAR !== null && s.marketModelAR !== undefined));
});
