import { test } from "node:test";
import assert from "node:assert/strict";
import { compositeBenchmark, sessionDates } from "../lib/benchmark.ts";
import { clockBucket, selectFilings } from "../lib/nseSelect.ts";
import type { PriceSeries } from "../lib/eventStudy.ts";

const ser = (sym: string, pts: [string, number][]): PriceSeries => ({ symbol: sym, source: "t", bars: pts.map(([date, close]) => ({ date, open: close, close, volume: 1 })) });

test("composite benchmark fills a missing ^NSEI day with ETF returns", () => {
  const nsei = ser("^NSEI", [["2026-12-11", 26000], ["2026-12-14", 26260], ["2026-12-16", 26260]]); // 12-15 missing
  const bees = ser("NIFTYBEES", [["2026-12-11", 280], ["2026-12-14", 282.8], ["2026-12-15", 285.628], ["2026-12-16", 280]]);
  const c = compositeBenchmark(nsei, bees)!;
  assert.deepEqual(c.bars.map((b) => b.date), ["2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16"]);
  assert.equal(c.bars[1].close, 26260); // index return used where available (+1%)
  assert.ok(Math.abs((c.bars[2].close as number) / 26260 - 1.01) < 1e-4); // ETF +1% fills the gap
  assert.ok(/filled with NIFTYBEES/.test(c.source));
  assert.equal(compositeBenchmark(nsei, undefined)!.bars.length, 3);
  assert.equal(compositeBenchmark(undefined, bees)!.bars.length, 4);
  assert.equal(compositeBenchmark(undefined, undefined), undefined);
});

test("session calendar uses all series, ignoring a single odd bar", () => {
  const a = ser("A", [["2026-12-14", 1], ["2026-12-15", 1], ["2026-12-16", 1]]);
  const b = ser("B", [["2026-12-14", 1], ["2026-12-15", 1], ["2026-12-16", 1]]);
  const n = ser("^NSEI", [["2026-12-14", 1], ["2026-12-16", 1]]);
  const odd = ser("C", [["2026-12-13", 1], ["2026-12-14", 1], ["2026-12-15", 1], ["2026-12-16", 1]]); // stray Sunday bar at its start
  const many = Array.from({ length: 5 }, (_, i) => ser("S" + i, [["2026-12-14", 1], ["2026-12-15", 1], ["2026-12-16", 1]]));
  const d = sessionDates([a, b, n, odd, ...many]);
  assert.ok(d.includes("2026-12-15"));
  assert.ok(!d.includes("2026-12-13")); // one series out of 9 is below the 30% threshold
  assert.deepEqual(sessionDates([n]), ["2026-12-14", "2026-12-16"]);
});

test("clock bucket and balanced selection", () => {
  assert.equal(clockBucket("2026-12-14 09:14:59"), "Pre-market");
  assert.equal(clockBucket("2026-12-14 15:30:00"), "During-market");
  assert.equal(clockBucket("2026-12-14 15:30:01"), "Post-market");
  assert.equal(clockBucket("2026-12-13 11:00:00"), "Non-trading day");
  assert.equal(clockBucket("14-Dec-2026 08:00:00"), "Pre-market");
  const items = [
    ...Array.from({ length: 3 }, (_, i) => ({ _time: `2026-12-1${i + 4} 08:0${i}:00` })), // 3 pre-market (rare)
    ...Array.from({ length: 300 }, (_, i) => ({ _time: `2026-12-${String(14 + (i % 5)).padStart(2, "0")} 1${i % 5}:${String(i % 60).padStart(2, "0")}:00` })),
    ...Array.from({ length: 300 }, (_, i) => ({ _time: `2026-12-${String(14 + (i % 5)).padStart(2, "0")} 1${6 + (i % 3)}:${String(i % 60).padStart(2, "0")}:00` })),
  ];
  const out = selectFilings(items, 60, "balanced");
  assert.equal(out.length, 60);
  const g = (b: string) => out.filter((o) => clockBucket(o._time) === b).length;
  assert.equal(g("Pre-market"), 3); // all rare ones kept
  assert.ok(Math.abs(g("During-market") - g("Post-market")) <= 1);
});

test("spread selection is not biased to the end of each day or to the newest days", () => {
  // 30 weekdays, 9 filings each between 10:00 and 15:20; pick 10 → should cover the whole month, mid-day times
  const days: string[] = [];
  for (let t = Date.parse("2026-11-02T00:00:00Z"); days.length < 30; t += 864e5) {
    const d = new Date(t); if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10));
  }
  const items = days.flatMap((d) => Array.from({ length: 9 }, (_, i) => ({ _time: `${d} ${String(10 + Math.floor(i * 40 / 60)).padStart(2, "0")}:${String((i * 40) % 60).padStart(2, "0")}:00` })));
  const out = selectFilings(items, 10, "spread");
  const picked = new Set(out.map((o) => o._time.slice(0, 10)));
  assert.equal(picked.size, 10);
  const sortedPicked = [...picked].sort();
  assert.ok(sortedPicked[0] <= days[4] && sortedPicked[9] >= days[25], "picks span the whole period, not just its newest days");
  assert.ok(out.every((o) => o._time.slice(11, 16) > "10:30" && o._time.slice(11, 16) < "15:00"), "first pick per day is mid-day, not the last filing");
});
