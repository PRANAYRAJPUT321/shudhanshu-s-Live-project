"use client";
import { useMemo, useState } from "react";
import { useData, type EventRow } from "@/components/DataProvider";
import { StatusBar } from "@/components/StatusBar";
import { kruskalWallis, mean, meanCI, median, oneWayAnova, quantile, sd, welchT } from "@/lib/stats";
import { fmtP, num, tone } from "@/lib/format";
import { downloadCsv, studyCsvRows } from "@/lib/exportCsv";
import { toCsv } from "@/lib/ingestion";

const GROUPS = ["Pre-market", "During-market", "Post-market", "Non-trading day"] as const;
const COLORS: Record<string, string> = { "Pre-market": "#2563eb", "During-market": "#64748b", "Post-market": "#ea580c", "Non-trading day": "#7c3aed" };

const METRICS = {
  marketAdjAR: { label: "Market-adjusted AR (pp)", get: (r: EventRow) => r.study.marketAdjAR },
  marketModelAR: { label: "Market-model AR (pp)", get: (r: EventRow) => r.study.marketModelAR },
  rawReturn: { label: "Raw return (%)", get: (r: EventRow) => r.study.rawReturn },
  absAR: { label: "|Market-adjusted AR| (pp) — reaction size", get: (r: EventRow) => (r.study.marketAdjAR == null ? null : Math.abs(r.study.marketAdjAR)) },
  gapReturn: { label: "Opening gap (%)", get: (r: EventRow) => r.study.gapReturn },
  car05: { label: "CAR [0,+5] (pp)", get: (r: EventRow) => r.study.car05 },
} as const;
type MetricKey = keyof typeof METRICS;

export default function Research() {
  const d = useData();
  const [metric, setMetric] = useState<MetricKey>("absAR");
  const [exBoundary, setExBoundary] = useState(true);
  const [exConfounded, setExConfounded] = useState(true);
  const [exExcluded, setExExcluded] = useState(true);
  const [dedupe, setDedupe] = useState(true);

  const { sample, flow } = useMemo(() => {
    const flow: [string, number][] = [["Filings loaded", d.rows.length]];
    let s = d.rows.filter((r) => r.study.status === "Complete");
    flow.push(["With completed price study", s.length]);
    if (exExcluded) { s = s.filter((r) => r.filing.research_eligibility !== "Excluded"); flow.push(["After removing 'Excluded' eligibility", s.length]); }
    if (exBoundary) { s = s.filter((r) => !r.filing.boundary_review); flow.push(["After removing ±5 min boundary timestamps", s.length]); }
    if (dedupe) {
      const seen = new Set<string>();
      s = s.filter((r) => { const k = `${r.filing.symbol}|${r.study.reactionDate}`; if (seen.has(k)) return false; seen.add(k); return true; });
      flow.push(["One event per company per reaction session", s.length]);
    }
    if (exConfounded) { s = s.filter((r) => r.confounded === 0); flow.push(["After removing same-session multi-filing events", s.length]); }
    const vals = s.filter((r) => METRICS[metric].get(r) != null);
    flow.push([`With ${METRICS[metric].label}`, vals.length]);
    return { sample: vals, flow };
  }, [d.rows, metric, exBoundary, exConfounded, exExcluded, dedupe]);

  const groups = GROUPS.map((g) => ({ g, x: sample.filter((r) => r.sessionState === g).map((r) => METRICS[metric].get(r) as number) }));
  const nonEmpty = groups.filter((g) => g.x.length);
  const anova = oneWayAnova(nonEmpty.map((g) => g.x));
  const kw = kruskalWallis(nonEmpty.map((g) => g.x));
  const pairs: [string, string][] = [["Pre-market", "Post-market"], ["Pre-market", "During-market"], ["During-market", "Post-market"]];
  const pairTests = pairs.map(([a, b]) => ({ a, b, t: welchT(groups.find((g) => g.g === a)!.x, groups.find((g) => g.g === b)!.x) }));

  const all = groups.flatMap((g) => g.x);
  const lo = all.length ? Math.min(...all, 0) : -1, hi = all.length ? Math.max(...all, 0) : 1;

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">Research design &amp; statistical analysis</div>
        <h1>Does announcement timing affect price reaction?</h1>
        <p className="lead">
          H₀: no difference in the reaction measure across pre-market, during-market and post-market groups. H₁: at least one group differs.
          Uses the dataset currently loaded on the dashboard ({d.source === "live" ? "live NSE" : d.source === "imported" ? "imported CSV" : "synthetic demo"}, {d.range.from} → {d.range.to}).
        </p>
      </section>
      <StatusBar />
      {d.source === "demo" && <div className="alert warn">Demo data is synthetic. Results below only illustrate the method — do not cite them.</div>}

      <section className="card">
        <div className="card-head">
          <h3>Sample construction</h3>
          <div className="row gap-s wrap">
            <select value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
              {(Object.keys(METRICS) as MetricKey[]).map((k) => <option key={k} value={k}>{METRICS[k].label}</option>)}
            </select>
            <button className="btn" disabled={!sample.length} onClick={() => downloadCsv("timing_research_sample.csv", toCsv(studyCsvRows(sample), Object.keys(studyCsvRows(sample)[0])))}>Export sample</button>
          </div>
        </div>
        <div className="row gap wrap">
          <label className="check"><input type="checkbox" checked={exExcluded} onChange={(e) => setExExcluded(e.target.checked)} /> Drop &apos;Excluded&apos; events</label>
          <label className="check"><input type="checkbox" checked={exBoundary} onChange={(e) => setExBoundary(e.target.checked)} /> Drop timestamps within 5 min of 09:15 / 15:30</label>
          <label className="check"><input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} /> One event per company-session</label>
          <label className="check"><input type="checkbox" checked={exConfounded} onChange={(e) => setExConfounded(e.target.checked)} /> Drop confounded (multiple filings same session)</label>
        </div>
        <ol className="flow">{flow.map(([l, n]) => <li key={l}><span>{l}</span><strong>{n}</strong></li>)}</ol>
      </section>

      <section className="card">
        <h3>Descriptive statistics by timing group — {METRICS[metric].label}</h3>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Group</th><th className="r">N</th><th className="r">Mean</th><th className="r">95% CI</th><th className="r">Median</th><th className="r">Std dev</th><th className="r">P10</th><th className="r">P90</th><th className="r">% positive</th></tr></thead>
            <tbody>
              {groups.map(({ g, x }) => {
                const ci = meanCI(x);
                return (
                  <tr key={g}>
                    <td><i className="sw" style={{ background: COLORS[g] }} /> {g}</td><td className="r">{x.length}</td>
                    <td className={`r ${tone(mean(x))}`}>{num(mean(x), 3)}</td><td className="r">{ci ? `${num(ci[0])} to ${num(ci[1])}` : "—"}</td>
                    <td className="r">{num(median(x), 3)}</td><td className="r">{num(sd(x), 3)}</td><td className="r">{num(quantile(x, 0.1))}</td><td className="r">{num(quantile(x, 0.9))}</td>
                    <td className="r">{x.length ? ((x.filter((v) => v > 0).length / x.length) * 100).toFixed(0) + "%" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {all.length > 0 && (
          <svg className="strip" viewBox="0 0 760 200" role="img" aria-label="Distribution of the metric by timing group">
            {(() => {
              const x = (v: number) => 150 + ((v - lo) / (hi - lo || 1)) * 590;
              return (
                <>
                  <line x1={x(0)} x2={x(0)} y1={8} y2={180} className="crosshair" />
                  {groups.map(({ g, x: vals }, gi) => (
                    <g key={g}>
                      <text x={140} y={30 + gi * 42} textAnchor="end" className="axis">{g} (n={vals.length})</text>
                      {vals.map((v, i) => <circle key={i} cx={x(v)} cy={26 + gi * 42 + ((i * 37) % 11) - 5} r={4} fill={COLORS[g]} fillOpacity={0.55} />)}
                      {vals.length > 0 && <rect x={x(median(vals)) - 1.5} y={14 + gi * 42} width={3} height={24} fill="#0f172a" />}
                    </g>
                  ))}
                  <text x={150} y={196} className="axis">{lo.toFixed(2)}</text>
                  <text x={740} y={196} textAnchor="end" className="axis">{hi.toFixed(2)}</text>
                  {lo < 0 && hi > 0 && <text x={x(0)} y={196} textAnchor="middle" className="axis">0</text>}
                </>
              );
            })()}
          </svg>
        )}
        <p className="muted small">Dots are individual events; black bar = group median.</p>
      </section>

      <section className="card">
        <h3>Inferential tests</h3>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Test</th><th className="r">Statistic</th><th className="r">df</th><th className="r">p-value</th><th>Effect size</th><th>Decision (α = 0.05)</th></tr></thead>
            <tbody>
              {[anova, kw].map((t, i) => t ? (
                <tr key={i}><td>{t.name}</td><td className="r">{t.statistic.toFixed(3)}</td><td className="r">{t.df}</td><td className="r">{fmtP(t.p)}</td><td>{t.effect}</td><td>{t.p < 0.05 ? "Reject H₀" : "Fail to reject H₀"}</td></tr>
              ) : <tr key={i}><td colSpan={6} className="muted">{i === 0 ? "ANOVA" : "Kruskal-Wallis"}: needs at least two groups with enough observations.</td></tr>)}
              {pairTests.map(({ a, b, t }) => t ? (
                <tr key={a + b}><td>Welch t: {a} vs {b}</td><td className="r">{t.t.toFixed(3)}</td><td className="r">{t.df.toFixed(1)}</td><td className="r">{fmtP(Math.min(1, t.p * 3))} <span className="muted small">(Bonferroni ×3)</span></td><td>—</td><td>{t.p * 3 < 0.05 ? "Different" : "No significant difference"}</td></tr>
              ) : <tr key={a + b}><td colSpan={6} className="muted">Welch t: {a} vs {b} — needs ≥2 events in each group.</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Kruskal-Wallis is preferred when returns are outlier-prone. Statistical significance is not economic significance or causality; report sample size, exclusions and sensitivity to the filters above.
        </p>
      </section>
    </main>
  );
}
