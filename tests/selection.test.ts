import { test } from "node:test";
import assert from "node:assert/strict";
import { isRoutineSubject, selectFilings } from "../lib/nseSelect.ts";
import { arPath, type PriceSeries } from "../lib/eventStudy.ts";

test("routine filter keeps material subjects", () => {
  for (const s of ["Copy of Newspaper Publication", "Trading Window", "Analysts/Institutional Investor Meet/Con. Call Updates", "Certificate under SEBI (Depositories and Participants) Regulations, 2018", "ESOP/ESOS/ESPS", "Shareholders meeting", "Spurt in Volume", "Price movement", "Clarification - Financial Results"])
    assert.equal(isRoutineSubject(s), true, s);
  for (const s of ["Financial Results", "Outcome of Board Meeting", "Bagging/Receiving of orders/contracts", "Acquisition", "Credit Rating- Revision", "Updates", "General Updates", "Press Release", "Resignation of Director/KMP/SMP", "Reply to Clarification- Financial results"])
    assert.equal(isRoutineSubject(s), false, s);
});

const mk = (days: string[], perDay: number) => days.flatMap((d) => Array.from({ length: perDay }, (_, i) => ({ _time: `${d} ${String(9 + (i % 9)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00`, id: `${d}-${i}` })));

test("latest mode returns newest first", () => {
  const items = mk(["2026-12-01", "2026-12-02", "2026-12-03"], 10);
  const out = selectFilings(items, 5, "latest");
  assert.equal(out.length, 5);
  assert.ok(out.every((o) => o._time.startsWith("2026-12-03")));
});

test("spread mode covers every day evenly and sorts newest first", () => {
  const days = Array.from({ length: 20 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const items = mk(days, 50);
  const out = selectFilings(items, 100, "spread");
  assert.equal(out.length, 100);
  const perDay = new Map<string, number>();
  out.forEach((o) => perDay.set(o._time.slice(0, 10), (perDay.get(o._time.slice(0, 10)) ?? 0) + 1));
  assert.equal(perDay.size, 20);
  assert.ok([...perDay.values()].every((n) => n === 5));
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1]._time >= out[i]._time);
  assert.equal(new Set(out.map((o) => o.id)).size, 100);
});

test("spread handles fewer items than limit and NSE date format", () => {
  assert.equal(selectFilings(mk(["2026-12-01"], 3), 10, "spread").length, 3);
  const nse = [{ _time: "16-Dec-2026 10:00:00" }, { _time: "15-Dec-2026 10:00:00" }, { _time: "15-Dec-2026 11:00:00" }];
  const out = selectFilings(nse, 2, "spread");
  assert.equal(new Set(out.map((o) => o._time.slice(0, 2))).size, 2);
});

test("arPath: daily AR, CAR cumulated, stops at missing benchmark", () => {
  const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"];
  const s: PriceSeries = { symbol: "X", source: "t", bars: dates.map((date, i) => ({ date, open: 100, close: [100, 101, 103, 102, 104, 104][i], volume: 1 })) };
  const b: PriceSeries = { symbol: "^NSEI", source: "t", bars: dates.slice(0, 5).map((date) => ({ date, open: 1, close: 1000, volume: null })) };
  const p = arPath("2026-12-03", s, b, 2, 5);
  assert.deepEqual(p.map((x) => x.k), [-1, 0, 1, 2]); // k=-2 has no prior bar; k=3 has no benchmark
  assert.ok(Math.abs(p[0].ar - 1) < 1e-9);
  assert.ok(Math.abs(p[1].car - (1 + (103 / 101 - 1) * 100)) < 1e-9);
  assert.deepEqual(arPath(null, s, b), []);
  assert.deepEqual(arPath("2026-12-03", s, undefined), []);
});
