/** Filing selection helpers for the live NSE queue (pure, unit-tested). */

/**
 * Administrative / procedural filing subjects that rarely carry price-relevant news.
 * "Material events only" drops these so the price studies focus on substantive disclosures.
 */
const ROUTINE = [
  /newspaper/i, /trading window/i, /analysts?\s*\/\s*institutional investor meet/i, /certificate under sebi/i,
  /loss of share/i, /duplicate share/i, /issue of duplicate/i, /compliances?[- ]certificate/i, /reg\.?\s*74/i,
  /change in (registrar|rta)/i, /^shareholders meeting$/i, /^copy of/i,
  /voting results/i, /scrutinizer/i, /^postal ballot/i, /^(esop|esos|esps)/i, /statement of deviation/i,
  /investor complaints/i, /related party transactions/i, /closure of trading/i, /^intimation of record date$/i,
  // exchange-initiated surveillance queries: raised *because* the price/volume already moved (reverse causality)
  /spurt in volume/i, /^price movement/i, /^clarification\s*-/i,
];

export function isRoutineSubject(subject: string): boolean {
  return ROUTINE.some((r) => r.test(subject.trim()));
}

/**
 * Pick up to `limit` items.
 *  - latest: newest first.
 *  - spread: stratified by IST calendar day, round-robin across days (days visited in an evenly
 *            spaced order; within a day, middle filing first, then quartiles, ...),
 *            so a long period is sampled evenly instead of only its last few hours.
 * Output is sorted newest first.
 */
export function selectFilings<T extends { _time: string }>(items: T[], limit: number, mode: "latest" | "spread" | "balanced"): T[] {
  const sorted = [...items].sort((a, b) => (a._time < b._time ? 1 : a._time > b._time ? -1 : 0));
  if (mode === "latest" || sorted.length <= limit) return sorted.slice(0, limit);
  if (mode === "balanced") {
    // equal share per timing group (each spread across days); unused share flows to the other groups
    const groups = new Map<string, T[]>();
    for (const it of sorted) { const g = clockBucket(it._time); if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(it); }
    const lists = [...groups.values()].map((g) => selectFilings(g, g.length, "spread"));
    const take = new Array(lists.length).fill(0);
    let left = limit;
    while (left > 0) {
      const open = lists.map((l, i) => i).filter((i) => take[i] < lists[i].length);
      if (!open.length) break;
      const share = Math.max(1, Math.floor(left / open.length));
      for (const i of open) { const add = Math.min(share, lists[i].length - take[i], left); take[i] += add; left -= add; if (!left) break; }
    }
    // within a group, the "spread" order is newest-first; re-spread the chosen subset across days
    const out = lists.flatMap((l, i) => selectFilings(l, take[i], "spread"));
    return out.sort((a, b) => (a._time < b._time ? 1 : a._time > b._time ? -1 : 0));
  }
  const byDay = new Map<string, T[]>();
  for (const it of sorted) {
    const day = normaliseDay(it._time);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(it);
  }
  // visit days in an evenly spread order (so fewer slots than days still covers the whole period),
  // and spread within each day too: first pick is the day's middle filing, not its last one
  const queues = evenOrder([...byDay.values()]).map((d) => evenOrder(d));
  const out: T[] = [];
  for (let round = 0; out.length < limit; round++) {
    let added = false;
    for (const q of queues) {
      if (round < q.length && out.length < limit) { out.push(q[round]); added = true; }
    }
    if (!added) break;
  }
  return out.sort((a, b) => (a._time < b._time ? 1 : a._time > b._time ? -1 : 0));
}

/** Reorder so that taking any prefix gives items spread across the list (midpoint bisection, no edge bias). */
export function evenOrder<T>(arr: T[]): T[] {
  const n = arr.length;
  if (n <= 1) return arr;
  const order: number[] = [];
  const seen = new Set<number>();
  const push = (i: number) => { if (!seen.has(i) && i >= 0 && i < n) { seen.add(i); order.push(i); } };
  let parts = 1;
  while (order.length < n) {
    for (let k = 0; k < parts; k++) push(Math.floor(((2 * k + 1) * n) / (2 * parts)));
    parts *= 2;
    if (parts > 4 * n) for (let i = 0; i < n; i++) push(i);
  }
  return order.map((i) => arr[i]);
}

/** Clock/weekday timing group of an IST timestamp string (holidays are resolved later with price data). */
export function clockBucket(t: string): "Pre-market" | "During-market" | "Post-market" | "Non-trading day" {
  const day = normaliseDay(t);
  const wd = new Date(day + "T00:00:00Z").getUTCDay();
  if (wd === 0 || wd === 6) return "Non-trading day";
  const hm = (t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/) ?? []).slice(1).map((x) => +(x ?? 0));
  const sec = (hm[0] ?? 0) * 3600 + (hm[1] ?? 0) * 60 + (hm[2] ?? 0);
  return sec < 33300 ? "Pre-market" : sec <= 55800 ? "During-market" : "Post-market";
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
function normaliseDay(t: string): string {
  const iso = t.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const nse = t.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (nse) return `${nse[3]}-${MONTHS[nse[2].toLowerCase()] ?? "00"}-${nse[1].padStart(2, "0")}`;
  return t.slice(0, 10);
}
