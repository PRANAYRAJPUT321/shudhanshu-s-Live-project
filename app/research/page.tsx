"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useData, type EventRow } from "@/components/DataProvider";
import { StatusBar } from "@/components/StatusBar";
import { CarChart } from "@/components/CarChart";
import { TIMING_COLORS, TimingChip } from "@/components/ui";
import { kruskalWallis, mean, meanCI, median, oneWayAnova, quantile, sd, welchT } from "@/lib/stats";
import { fmtP, num, tone } from "@/lib/format";
import { downloadCsv, studyCsvRows } from "@/lib/exportCsv";
import { toCsv } from "@/lib/ingestion";

const GROUPS = ["Pre-market", "During-market", "Post-market", "Non-trading day"] as const;

const METRICS = {
  absAR: { label: "|Market-adjusted AR| (pp): reaction size", get: (r: EventRow) => (r.study.marketAdjAR == null ? null : Math.abs(r.study.marketAdjAR)) },
  marketAdjAR: { label: "Market-adjusted AR (pp): signed", get: (r: EventRow) => r.study.marketAdjAR },
  marketModelAR: { label: "Market-model AR (pp)", get: (r: EventRow) => r.study.marketModelAR },
  rawReturn: { label: "Raw return (%)", get: (r: EventRow) => r.study.rawReturn },
  gapReturn: { label: "Opening gap (%)", get: (r: EventRow) => r.study.gapReturn },
  car01: { label: "CAR [0,+1] (pp)", get: (r: EventRow) => r.study.car01 },
  car05: { label: "CAR [0,+5] (pp)", get: (r: EventRow) => r.study.car05 },
  volumeRatio: { label: "Abnormal volume (×)", get: (r: EventRow) => r.study.volumeRatio },
} as const;
type MetricKey = keyof typeof METRICS;

export default function Research() {
  const d = useData();
  const [metric, setMetric] = useState<MetricKey>("absAR");
  const [exBoundary, setExBoundary] = useState(true);
  const [exConfounded, setExConfounded] = useState(true);
  const [exExcluded, setExExcluded] = useState(true);
  const [dedupe, setDedupe] = useState(true);
  const [carAbs, setCarAbs] = useState(true);

  const { base, sample, flow } = useMemo(() => {
    const flow: [string, number][] = [["Filings loaded", d.rows.length]];
    let s = d.rows.filter((r) => r.study.status === "Complete");
    flow.push(["Completed price study", s.length]);
    if (exExcluded) { s = s.filter((r) => r.filing.research_eligibility !== "Excluded"); flow.push(["Not marked 'Excluded'", s.length]); }
    if (exBoundary) { s = s.filter((r) => !r.filing.boundary_review); flow.push(["Not within ±5 min of 09:15/15:30", s.length]); }
    if (dedupe) {
      const seen = new Set<string>();
      s = s.filter((r) => { const k = `${r.filing.symbol}|${r.study.reactionDate}`; if (seen.has(k)) return false; seen.add(k); return true; });
      flow.push(["One event per company-session", s.length]);
    }
    if (exConfounded) { s = s.filter((r) => r.confounded === 0); flow.push(["No other same-session filing", s.length]); }
    const base = s;
    const vals = s.filter((r) => METRICS[metric].get(r) != null);
    flow.push([`Has ${METRICS[metric].label.split(":")[0]}`, vals.length]);
    return { base, sample: vals, flow };
  }, [d.rows, metric, exBoundary, exConfounded, exExcluded, dedupe]);

  const groups = GROUPS.map((g) => ({ g, x: sample.filter((r) => r.sessionState === g).map((r) => METRICS[metric].get(r) as number) }));
  const nonEmpty = groups.filter((g) => g.x.length);
  const anova = oneWayAnova(nonEmpty.map((g) => g.x));
  const kw = kruskalWallis(nonEmpty.map((g) => g.x));
  const pairs: [string, string][] = [["Pre-market", "Post-market"], ["Pre-market", "During-market"], ["During-market", "Post-market"], ["Post-market", "Non-trading day"]];
  const pairTests = pairs.map(([a, b]) => ({ a, b, t: welchT(groups.find((g) => g.g === a)!.x, groups.find((g) => g.g === b)!.x) }));
  const bonf = pairs.length;

  // Event-study figure: mean CAR path by timing group
  const carSeries = GROUPS.map((g) => {
    const evs = base.filter((r) => r.sessionState === g && r.path.length);
    const points: { x: number; y: number; n: number }[] = [];
    for (let k = -5; k <= 10; k++) {
      const v = evs.map((r) => {
        const p = r.path.find((q) => q.k === k);
        if (!p) return null;
        const p0 = r.path.find((q) => q.k === -1);
        // re-base at k = -1 and align sign to the reaction-day direction when showing magnitude
        const car = p.car - (p0?.car ?? 0);
        const dir = Math.sign(r.path.find((q) => q.k === 0)?.ar ?? 1) || 1;
        return carAbs ? car * dir : car;
      }).filter((x): x is number => x !== null);
      if (v.length >= 2) points.push({ x: k, y: mean(v), n: v.length });
    }
    return { name: g, color: TIMING_COLORS[g], points };
  }).filter((s) => s.points.length > 1);

  // Category x timing
  const cats = useMemo(() => {
    const m = new Map<string, EventRow[]>();
    base.forEach((r) => { const k = r.filing.subject || "(none)"; m.set(k, [...(m.get(k) ?? []), r]); });
    return [...m.entries()].map(([c, rs]) => ({
      c, n: rs.length,
      cells: GROUPS.map((g) => { const x = rs.filter((r) => r.sessionState === g && r.study.marketAdjAR != null).map((r) => Math.abs(r.study.marketAdjAR!)); return { n: x.length, v: x.length ? mean(x) : null }; }),
      all: mean(rs.filter((r) => r.study.marketAdjAR != null).map((r) => Math.abs(r.study.marketAdjAR!))),
    })).sort((a, b) => b.n - a.n).slice(0, 15);
  }, [base]);

  const all = groups.flatMap((g) => g.x);
  const lo = all.length ? Math.min(...all, 0) : -1, hi = all.length ? Math.max(...all, 0) : 1;
  const src = d.applied?.source;
  const verdict = kw ? (kw.p < 0.05 ? "significant" : "not significant") : null;

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">Research design &amp; statistical analysis</div>
        <h1>Does announcement timing affect price reaction?</h1>
        <p className="lead">
          H₀: the reaction measure is the same for pre-market, during-market, post-market and non-trading-day filings. H₁: at least one group differs.
          This page analyses the dataset loaded on the dashboard ({src === "live" ? "live NSE" : src === "imported" ? "My dataset" : src === "demo" ? "synthetic demo" : "loading…"}
          {d.applied ? `, ${d.applied.from} → ${d.applied.to}` : ""}). Change the source or period in the sidebar.
        </p>
      </section>
      <StatusBar />
      {src === "demo" && <div className="alert warn">Demo data is synthetic. These results only illustrate the method; do not cite them.</div>}

      {kw && (
        <section className={`card verdict ${kw.p < 0.05 ? "sig" : ""}`}>
          <div className="eyebrow">Headline result · {METRICS[metric].label}</div>
          <p className="verdict-text">
            Across {sample.length} eligible events, the difference between timing groups is <strong>{verdict}</strong> at the 5% level
            (Kruskal–Wallis H = {kw.statistic.toFixed(2)}, p = {fmtP(kw.p)}).
            {nonEmpty.length > 1 && <> Largest group mean: <strong>{[...nonEmpty].sort((a, b) => mean(b.x) - mean(a.x))[0].g}</strong> ({num(Math.max(...nonEmpty.map((g) => mean(g.x))), 2)}).</>}
          </p>
          {sample.length < 60 && <p className="muted small mb-0">Small sample: for a defensible conclusion, analyse 200–300 filings over 1–3 months (sidebar → Last 3 months, 300 filings, Spread over period), or build up My dataset over time.</p>}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>1 · Sample construction</h2>
          <div className="row gap-s wrap">
            <select aria-label="Reaction measure" value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
              {(Object.keys(METRICS) as MetricKey[]).map((k) => <option key={k} value={k}>{METRICS[k].label}</option>)}
            </select>
            <button className="btn" disabled={!sample.length} onClick={() => downloadCsv("timing_research_sample.csv", toCsv(studyCsvRows(sample), Object.keys(studyCsvRows(sample)[0])))}>Export sample CSV</button>
          </div>
        </div>
        <div className="row gap wrap">
          <label className="check"><input type="checkbox" checked={exExcluded} onChange={(e) => setExExcluded(e.target.checked)} /> Drop events marked &lsquo;Excluded&rsquo;</label>
          <label className="check"><input type="checkbox" checked={exBoundary} onChange={(e) => setExBoundary(e.target.checked)} /> Drop timestamps within 5 min of 09:15 / 15:30</label>
          <label className="check"><input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} /> One event per company-session</label>
          <label className="check"><input type="checkbox" checked={exConfounded} onChange={(e) => setExConfounded(e.target.checked)} /> Drop confounded events</label>
        </div>
        <ol className="flow" aria-label="Sample flow">{flow.map(([l, n], i) => <li key={l}><span className="muted small">{i + 1}</span><span>{l}</span><strong>{n}</strong></li>)}</ol>
      </section>

      <section className="card">
        <h2>2 · Descriptive statistics by timing group</h2>
        <p className="muted small">{METRICS[metric].label}</p>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Group</th><th className="r">N</th><th className="r">Mean</th><th className="r">95% CI</th><th className="r">Median</th><th className="r">Std dev</th><th className="r">P10</th><th className="r">P90</th><th className="r">% positive</th></tr></thead>
            <tbody>
              {groups.map(({ g, x }) => {
                const ci = meanCI(x);
                return (
                  <tr key={g}>
                    <td><TimingChip state={g} /></td><td className="r">{x.length}</td>
                    <td className={`r strong ${tone(mean(x))}`}>{num(mean(x), 3)}</td><td className="r">{ci ? `${num(ci[0])} to ${num(ci[1])}` : "—"}</td>
                    <td className="r">{num(median(x), 3)}</td><td className="r">{num(sd(x), 3)}</td><td className="r">{num(quantile(x, 0.1))}</td><td className="r">{num(quantile(x, 0.9))}</td>
                    <td className="r">{x.length ? ((x.filter((v) => v > 0).length / x.length) * 100).toFixed(0) + "%" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {all.length > 0 && (
          <svg className="strip" viewBox="0 0 760 200" role="img" aria-label="Distribution of the measure by timing group">
            {(() => {
              const x = (v: number) => 170 + ((v - lo) / (hi - lo || 1)) * 570;
              return (
                <>
                  {lo < 0 && hi > 0 && <line x1={x(0)} x2={x(0)} y1={8} y2={180} className="crosshair" />}
                  {groups.map(({ g, x: vals }, gi) => (
                    <g key={g}>
                      <text x={160} y={30 + gi * 42} textAnchor="end" className="axis">{g} (n={vals.length})</text>
                      {vals.map((v, i) => <circle key={i} cx={x(v)} cy={26 + gi * 42 + ((i * 37) % 13) - 6} r={4} fill={TIMING_COLORS[g]} fillOpacity={0.5} />)}
                      {vals.length > 0 && <rect x={x(median(vals)) - 1.5} y={13 + gi * 42} width={3} height={26} fill="#0f172a" />}
                      {vals.length > 0 && <path d={`M${x(mean(vals))},${11 + gi * 42} l-5,-7 h10 z`} fill="#e11d48" />}
                    </g>
                  ))}
                  <text x={170} y={196} className="axis">{lo.toFixed(2)}</text>
                  <text x={740} y={196} textAnchor="end" className="axis">{hi.toFixed(2)}</text>
                  {lo < 0 && hi > 0 && <text x={x(0)} y={196} textAnchor="middle" className="axis">0</text>}
                </>
              );
            })()}
          </svg>
        )}
        <p className="muted small">Dots are individual events. Black bar = median; red marker = mean.</p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>3 · Event-study figure: average cumulative abnormal return</h2>
          <label className="check"><input type="checkbox" checked={carAbs} onChange={(e) => setCarAbs(e.target.checked)} /> Align by reaction direction (magnitude view)</label>
        </div>
        {carSeries.length ? (
          <CarChart yLabel="Average CAR by timing group" series={carSeries} height={300} />
        ) : <p className="muted">Needs at least two completed events per group with price data around the event.</p>}
        <p className="muted small">
          CAR re-based to zero at k = −1 (the baseline session). With alignment on, each event is signed by its day-0 direction so positive and negative news don&apos;t cancel.
          This shows how large the reaction is and whether it persists (drift) or reverses. Hover to see n per point.
        </p>
      </section>

      <section className="card">
        <h2>4 · Inferential tests</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Test</th><th className="r">Statistic</th><th className="r">df</th><th className="r">p-value</th><th>Effect size</th><th>Decision (α = 0.05)</th></tr></thead>
            <tbody>
              {[anova, kw].map((t, i) => t ? (
                <tr key={i}><td>{t.name}</td><td className="r">{t.statistic.toFixed(3)}</td><td className="r">{t.df}</td><td className="r strong">{fmtP(t.p)}</td><td>{t.effect}</td><td>{t.p < 0.05 ? <span className="badge high">Reject H₀</span> : <span className="badge low">Fail to reject H₀</span>}</td></tr>
              ) : <tr key={i}><td colSpan={6} className="muted">{i === 0 ? "ANOVA" : "Kruskal–Wallis"}: needs at least two groups with 2+ observations.</td></tr>)}
              {pairTests.map(({ a, b, t }) => t ? (
                <tr key={a + b}><td>Welch t-test: {a} vs {b}</td><td className="r">{t.t.toFixed(3)}</td><td className="r">{t.df.toFixed(1)}</td><td className="r">{fmtP(Math.min(1, t.p * bonf))} <span className="muted small">(Bonferroni ×{bonf})</span></td><td>—</td><td>{t.p * bonf < 0.05 ? "Different" : "No significant difference"}</td></tr>
              ) : <tr key={a + b}><td colSpan={6} className="muted">Welch t-test: {a} vs {b} needs 2+ events in each group.</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Kruskal–Wallis is preferred because returns are fat-tailed. Statistical significance ≠ economic significance or causality. Report sample size, exclusions and sensitivity to the filters above.
        </p>
      </section>

      <section className="card">
        <h2>5 · Does it vary by announcement category?</h2>
        <p className="muted small">Mean |market-adjusted AR| (pp) by category and timing, with n in brackets. Top 15 categories in the filtered sample.</p>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Category</th><th className="r">N</th>{GROUPS.map((g) => <th key={g} className="r">{g}</th>)}<th className="r">All</th></tr></thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.c}>
                  <td className="subject"><span className="clamp">{c.c}</span></td><td className="r">{c.n}</td>
                  {c.cells.map((cell, i) => <td key={i} className="r">{cell.v === null ? <span className="muted">—</span> : <>{cell.v.toFixed(2)} <span className="muted small">({cell.n})</span></>}</td>)}
                  <td className="r strong">{num(c.all)}</td>
                </tr>
              ))}
              {!cats.length && <tr><td colSpan={7} className="empty">No completed events yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="muted small mt-s">Definitions: <Link href="/methodology">Methodology</Link>.</p>
      </section>
    </main>
  );
}
