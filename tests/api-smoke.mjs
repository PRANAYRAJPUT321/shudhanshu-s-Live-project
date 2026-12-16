// API smoke tests. Usage: node tests/api-smoke.mjs https://filinglens-nse-timing.vercel.app [--allow-nse-block]
const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const allowNseBlock = process.argv.includes("--allow-nse-block");
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  ✓", msg); } else { fail++; console.log("  ✗", msg); } };
const get = async (p) => { const t = Date.now(); const r = await fetch(BASE + p); const j = await r.json().catch(() => null); return { status: r.status, j, ms: Date.now() - t }; };
const ist = (d) => new Date(Date.now() + 330 * 60000 - d * 86400000).toISOString().slice(0, 10);

console.log(`API smoke tests against ${BASE}`);
console.log("prices");
{
  const { status, j, ms } = await get(`/api/prices?symbols=TCS,RELIANCE,M%26M,BAJAJ-AUTO,^NSEI,NOTAREALSYM123&from=${ist(400)}&to=${ist(0)}`);
  ok(status === 200 && j?.ok, `200 ok (${ms} ms)`);
  for (const s of ["TCS", "RELIANCE", "M&M", "BAJAJ-AUTO", "^NSEI"]) {
    const b = j?.series?.[s]?.bars ?? [];
    ok(b.length > 200 && !j.series[s].error, `${s}: ${b.length} daily bars`);
    ok(b.every((x, i) => i === 0 || x.date > b[i - 1].date), `${s}: dates strictly increasing`);
    ok(b.every((x) => x.close > 0), `${s}: positive closes`);
    ok(!b.some((x) => [0, 6].includes(new Date(x.date + "T00:00:00Z").getUTCDay())), `${s}: no weekend sessions`);
  }
  ok(!!j?.series?.NOTAREALSYM123?.error, "unknown symbol reports an error instead of fake data");
  const today = ist(0), nowIst = new Date(Date.now() + 330 * 60000);
  if (nowIst.getUTCHours() < 16) ok(!(j?.series?.TCS?.bars ?? []).some((x) => x.date === today), "in-progress session excluded before 16:00 IST");
}
{
  const { status } = await get(`/api/prices?symbols=&from=2026-01-01&to=2026-01-02`);
  ok(status === 400, "missing symbols → 400");
  const r2 = await get(`/api/prices?symbols=TCS&from=bad&to=2026-01-02`);
  ok(r2.status === 400, "bad date → 400");
}

console.log("nse");
{
  const r = await get(`/api/nse?from=${ist(5)}&to=${ist(0)}&limit=1&mode=x`);
  ok([200, 502].includes(r.status), `responds (${r.status}, ${r.ms} ms)`);
  if (r.status === 502) {
    ok(typeof r.j?.error === "string" && typeof r.j?.hint === "string", `graceful error: ${r.j?.error}`);
    if (!allowNseBlock) ok(false, "NSE reachable (run with --allow-nse-block where NSE blocks the host)");
  } else {
    const m = await get(`/api/nse?from=${ist(29)}&to=${ist(0)}&limit=120&mode=spread&scope=material`);
    ok(m.j?.ok && m.j.returned === 120, `1-month spread: ${m.j?.returned} of ${m.j?.total} (${m.ms} ms)`);
    const days = new Set(m.j.rows.map((x) => x.announcement_time.slice(0, 10)));
    ok(days.size >= 15, `spread covers ${days.size} distinct days`);
    ok(m.j.rows.every((x) => x.symbol && x.subject && /^https?:\/\//.test(x.source_url)), "rows have symbol, subject, URL");
    ok(m.j.categories.length > 10 && m.j.categories[0].count >= m.j.categories[1].count, `${m.j.categories.length} category facets, sorted`);
    ok(!m.j.rows.some((x) => /newspaper|trading window/i.test(x.subject)), "material scope drops routine filings");
    const cat = m.j.categories[0].name;
    const c = await get(`/api/nse?from=${ist(29)}&to=${ist(0)}&limit=20&category=${encodeURIComponent(cat)}`);
    ok(c.j?.rows.every((x) => x.subject === cat), `category filter "${cat}"`);
    const l = await get(`/api/nse?from=${ist(29)}&to=${ist(0)}&limit=10&mode=latest&scope=all`);
    ok(l.j?.rows.every((x, i, a) => i === 0 || a[i - 1].announcement_time >= x.announcement_time), "latest mode sorted newest first");
    const hhmm = (t) => t.slice(11, 16), pre = (rows) => rows.filter((x) => hhmm(x.announcement_time) < "09:15").length;
    const bal = await get(`/api/nse?from=${ist(29)}&to=${ist(0)}&limit=120&mode=balanced&scope=material`);
    ok(bal.j?.ok && bal.j.mode === "balanced" && bal.j.returned === 120, `balanced mode returns 120 (${bal.ms} ms)`);
    ok(pre(bal.j.rows) >= pre(m.j.rows) && pre(bal.j.rows) > 0, `balanced over-samples rare pre-market filings (${pre(bal.j.rows)} vs ${pre(m.j.rows)} in spread)`);
  }
  ok((await get(`/api/nse?from=2026-12-10&to=2026-12-01`)).status === 400, "from > to → 400");
  ok((await get(`/api/nse?from=2025-01-01&to=2026-12-01`)).status === 400, "range > 6 months → 400");
}

console.log("pages");
for (const p of ["/", "/research", "/ingest", "/methodology", "/sample_filings.csv"]) {
  const r = await fetch(BASE + p);
  ok(r.status === 200, `${p} → ${r.status}`);
}
ok((await fetch(BASE + "/does-not-exist")).status === 404, "unknown page → 404");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
