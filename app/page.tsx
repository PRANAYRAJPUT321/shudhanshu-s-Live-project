"use client";
import { useEffect, useMemo, useState } from "react";
import { useData, type EventRow } from "@/components/DataProvider";
import { PriceChart } from "@/components/PriceChart";
import { formatIst } from "@/lib/calendar";
import { mean } from "@/lib/stats";
import { IMPACT_RULE } from "@/lib/eventStudy";
import { fmtDate, inr, num, pct, pp, signedInr, tone } from "@/lib/format";
import { toCsv } from "@/lib/ingestion";
import { downloadCsv, studyCsvRows } from "@/lib/exportCsv";
import { StatusBar } from "@/components/StatusBar";

const impactClass = (i: string) => (i === "High" ? "badge high" : i === "Medium" ? "badge med" : i === "Low" ? "badge low" : "badge na");

export default function Dashboard() {
  const d = useData();
  const [query, setQuery] = useState("");
  const [onlyComplete, setOnlyComplete] = useState(false);
  const [company, setCompany] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [tab, setTab] = useState<"price" | "details" | "method">("price");

  const companies = useMemo(() => {
    const m = new Map<string, string>();
    d.rows.forEach((r) => m.set(r.filing.symbol, r.filing.company_name));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [d.rows]);

  useEffect(() => {
    if (!d.rows.length) { setCompany(""); setSelectedId(""); return; }
    const firstComplete = d.rows.find((r) => r.study.status === "Complete") ?? d.rows[0];
    if (!d.rows.some((r) => r.filing.announcement_id === selectedId)) {
      setCompany(firstComplete.filing.symbol);
      setSelectedId(firstComplete.filing.announcement_id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.rows]);

  const companyRows = d.rows.filter((r) => r.filing.symbol === company);
  const selected = d.rows.find((r) => r.filing.announcement_id === selectedId);

  const filtered = d.rows.filter((r) => {
    if (onlyComplete && r.study.status !== "Complete") return false;
    if (!query) return true;
    const q = query.toLowerCase();
    return [r.filing.symbol, r.filing.company_name, r.filing.subject].some((t) => t.toLowerCase().includes(q));
  });

  const complete = d.rows.filter((r) => r.study.status === "Complete");
  const avgMove = complete.length ? mean(complete.map((r) => r.study.rawReturn!)) : null;
  const avgAbs = complete.length ? mean(complete.map((r) => Math.abs(r.study.marketAdjAR ?? r.study.rawReturn!))) : null;
  const high = complete.filter((r) => r.study.impact === "High").length;

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">Portfolio event intelligence</div>
        <h1>NSE announcement monitor</h1>
        <p className="lead">
          Live filings, observed price reaction and focused event analysis. Choose a timeline, then investigate any company.
          Research question: <em>does announcement timing (pre-market vs during vs post-market) change the short-term price reaction?</em>
        </p>
      </section>

      <StatusBar />

      <div className="kpis five">
        <Kpi label="Total announcements" value={String(d.rows.length)} foot={d.source === "live" ? "Live NSE queue" : d.source === "demo" ? "Synthetic demo" : "Imported CSV"} />
        <Kpi label="Companies covered" value={String(companies.length)} foot="NSE listed companies" />
        <Kpi label="Avg. post-filing move" value={pct(avgMove)} foot="reaction-session close" valueTone={tone(avgMove)} />
        <Kpi label="Completed price studies" value={String(complete.length)} foot={`avg |AR| ${avgAbs === null ? "—" : avgAbs.toFixed(2) + " pp"}`} />
        <Kpi label="High-impact events" value={String(high)} foot="among completed studies" />
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Recent announcements &amp; market reaction</h3>
          <div className="row gap-s wrap">
            <input className="search" placeholder="Search e.g. Reliance, results, 5PAISA" value={query} onChange={(e) => setQuery(e.target.value)} />
            <label className="check"><input type="checkbox" checked={onlyComplete} onChange={(e) => setOnlyComplete(e.target.checked)} /> Price-confirmed only</label>
            <button className="btn" disabled={!d.rows.length} onClick={() => downloadCsv("filinglens_event_study.csv", toCsv(studyCsvRows(d.rows), Object.keys(studyCsvRows(d.rows)[0] ?? {})))}>Export CSV</button>
          </div>
        </div>
        <p className="muted small">
          Showing {filtered.length} of {d.rows.length} filings ({complete.length} completed price studies). Newer filings enter the price view after their real reaction-session close is available.
        </p>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Company</th><th>Announced (IST)</th><th>Timing</th><th className="r">Pre-filing close</th><th className="r">Post-filing close</th>
                <th className="r">Move</th><th className="r">Change %</th><th className="r">AR vs NIFTY</th><th>Post-price date</th><th>Impact</th><th>Announcement</th><th>Filing</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const s = r.study, f = r.filing;
                return (
                  <tr key={f.announcement_id} className={f.announcement_id === selectedId ? "sel" : ""}
                    onClick={() => { setCompany(f.symbol); setSelectedId(f.announcement_id); document.getElementById("event-study")?.scrollIntoView({ behavior: "smooth" }); }}>
                    <td className="strong">{f.company_name}<div className="muted small">{f.symbol}</div></td>
                    <td className="nowrap">{formatIst(f.announcement_ms).replace(" IST", "")}</td>
                    <td><span className={`chip ${r.sessionState.replace(/\s/g, "-").toLowerCase()}`}>{r.sessionState}</span></td>
                    <td className="r">{inr(s.preClose)}</td>
                    <td className="r">{s.status === "Complete" ? inr(s.postClose) : <span className="muted">{s.status}</span>}</td>
                    <td className={`r ${tone(s.move)}`}>{signedInr(s.move)}</td>
                    <td className={`r ${tone(s.rawReturn)}`}>{pct(s.rawReturn)}</td>
                    <td className={`r ${tone(s.marketAdjAR)}`}>{pp(s.marketAdjAR)}</td>
                    <td className="nowrap">{fmtDate(s.reactionDate ?? r.reactionSession)}</td>
                    <td><span className={impactClass(s.impact)}>{s.impact}</span></td>
                    <td className="subject" title={f.subject}>{f.subject}{r.confounded > 0 && <span className="badge warn" title="Other filings by this company map to the same reaction session">+{r.confounded} same session</span>}</td>
                    <td>{f.origin === "demo" ? <span className="muted">demo</span> : <a href={f.source_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Open</a>}</td>
                  </tr>
                );
              })}
              {!filtered.length && <tr><td colSpan={12} className="muted center">{d.loading ?? "No filings for this selection."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" id="event-study">
        <div className="card-head">
          <h3>Event study analysis</h3>
          <div className="row gap-s wrap">
            <select value={company} onChange={(e) => { setCompany(e.target.value); const first = d.rows.find((r) => r.filing.symbol === e.target.value); if (first) setSelectedId(first.filing.announcement_id); }}>
              {companies.map(([sym, name]) => <option key={sym} value={sym}>{name} ({sym})</option>)}
            </select>
            <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
              {companyRows.map((r) => <option key={r.filing.announcement_id} value={r.filing.announcement_id}>{fmtDate(r.filing.announcement_time_ist)} · {r.filing.subject.slice(0, 60)}</option>)}
            </select>
          </div>
        </div>
        {selected ? <EventStudy row={selected} tab={tab} setTab={setTab} /> : <p className="muted">Select an announcement.</p>}
      </section>
    </main>
  );
}

function Kpi({ label, value, foot, valueTone = "" }: { label: string; value: string; foot: string; valueTone?: string }) {
  return (
    <div className="kpi card">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value ${valueTone}`}>{value}</div>
      <span className="pill">↑ {foot}</span>
    </div>
  );
}

function EventStudy({ row, tab, setTab }: { row: EventRow; tab: string; setTab: (t: "price" | "details" | "method") => void }) {
  const d = useData();
  const f = row.filing, s = row.study;
  const stock = d.prices[f.symbol];
  return (
    <div className="study">
      <div className="eyebrow">Selected announcement</div>
      <h4 className="mt-0">{f.symbol} — {f.subject}</h4>
      <div className="kpis four">
        <Kpi label="Pre-filing close" value={inr(s.preClose)} foot={s.baselineDate ? fmtDate(s.baselineDate) : "baseline"} />
        <Kpi label="Post-filing close" value={s.status === "Complete" ? inr(s.postClose) : s.status} foot={fmtDate(s.reactionDate ?? row.reactionSession)} />
        <Kpi label="Price move" value={signedInr(s.move)} foot="Post minus pre close" valueTone={tone(s.move)} />
        <Kpi label="Price change" value={pct(s.rawReturn)} foot={`AR vs NIFTY ${pp(s.marketAdjAR)}`} valueTone={tone(s.rawReturn)} />
      </div>
      {s.reason && <div className="alert warn">{s.reason}</div>}
      <div className="tabs">
        <button className={tab === "price" ? "on" : ""} onClick={() => setTab("price")}>Price movement</button>
        <button className={tab === "details" ? "on" : ""} onClick={() => setTab("details")}>Company &amp; filing details</button>
        <button className={tab === "method" ? "on" : ""} onClick={() => setTab("method")}>Abnormal-return metrics</button>
      </div>
      {tab === "price" && (
        <div className="grid-2-1">
          <div>
            <h3>Stock price around announcement · {f.symbol}</h3>
            {stock && !stock.error && row.reactionSession ? (
              <PriceChart stock={stock} bench={d.bench} baselineDate={s.baselineDate} reactionDate={s.reactionDate ?? row.reactionSession} />
            ) : <p className="muted">{stock?.error ?? "No price data loaded for this symbol."}</p>}
            <div className="card inner">
              <div className="eyebrow">Announcement detail</div>
              <div className="strong">{f.company_name}</div>
              <p>{f.details || f.subject}</p>
              {f.origin !== "demo" && <a href={f.source_url} target="_blank" rel="noreferrer">Open original filing ↗</a>}
            </div>
          </div>
          <div className="stack">
            <h3>Key price metrics</h3>
            <Kpi label="Opening gap" value={pct(s.gapReturn)} foot="reaction open vs baseline close" valueTone={tone(s.gapReturn)} />
            <Kpi label="NIFTY 50 same window" value={pct(s.benchReturn)} foot="benchmark return" valueTone={tone(s.benchReturn)} />
            <Kpi label="Abnormal volume" value={s.volumeRatio ? s.volumeRatio.toFixed(2) + "×" : "—"} foot="vs prior 20 sessions" />
            <div className="kpi card"><div className="kpi-label">Impact</div><div className="kpi-value"><span className={impactClass(s.impact)}>{s.impact}</span></div><span className="muted small">{IMPACT_RULE}</span></div>
          </div>
        </div>
      )}
      {tab === "details" && (
        <table className="kv">
          <tbody>
            <tr><th>Announcement ID</th><td>{f.announcement_id}</td></tr>
            <tr><th>Company / symbol</th><td>{f.company_name} ({f.symbol})</td></tr>
            <tr><th>Raw timestamp</th><td>{f.announcement_time}</td></tr>
            <tr><th>Parsed (IST)</th><td>{formatIst(f.announcement_ms)}</td></tr>
            <tr><th>Timing bucket (clock rule)</th><td>{f.timing_bucket}</td></tr>
            <tr><th>Session state (calendar-aware)</th><td>{row.sessionState}</td></tr>
            <tr><th>Reaction-session mapping</th><td>{row.mappingRule}</td></tr>
            <tr><th>Boundary review</th><td>{f.boundary_review ? "Yes - within 5 minutes of 09:15 / 15:30" : "No"}</td></tr>
            <tr><th>Same-session filings (confounding)</th><td>{row.confounded ? `${row.confounded} other filing(s) by ${f.symbol} map to the same session` : "None in loaded set"}</td></tr>
            <tr><th>Source</th><td>{f.origin === "demo" ? "Synthetic demo record" : <a href={f.source_url} target="_blank" rel="noreferrer">{f.source_url}</a>}</td></tr>
            <tr><th>Price source</th><td>{stock?.source ?? "—"}</td></tr>
            <tr><th>Validation</th><td>{f.validation_message}</td></tr>
          </tbody>
        </table>
      )}
      {tab === "method" && (
        <table className="kv">
          <tbody>
            <tr><th>Baseline close (P₀)</th><td>{inr(s.preClose)} on {fmtDate(s.baselineDate)}</td></tr>
            <tr><th>Reaction close (P₁)</th><td>{inr(s.postClose)} on {fmtDate(s.reactionDate)}</td></tr>
            <tr><th>Simple return = (P₁/P₀ − 1)×100</th><td className={tone(s.rawReturn)}>{pct(s.rawReturn, 3)}</td></tr>
            <tr><th>Opening gap</th><td className={tone(s.gapReturn)}>{pct(s.gapReturn, 3)}</td></tr>
            <tr><th>NIFTY 50 return</th><td>{pct(s.benchReturn, 3)}</td></tr>
            <tr><th>Market-adjusted AR</th><td className={tone(s.marketAdjAR)}>{pp(s.marketAdjAR, 3)}</td></tr>
            <tr><th>Market model (α, β)</th><td>{s.alpha === undefined ? "Not enough estimation data (needs 60+ sessions)" : `α = ${num(s.alpha, 4)}, β = ${num(s.beta, 3)} (120-session window ending 10 sessions before)`}</td></tr>
            <tr><th>Market-model AR = Rᵢ − (α + βRₘ)</th><td className={tone(s.marketModelAR)}>{pp(s.marketModelAR, 3)}</td></tr>
            <tr><th>CAR [0, +1]</th><td className={tone(s.car01)}>{pp(s.car01, 3)}</td></tr>
            <tr><th>CAR [0, +5]</th><td className={tone(s.car05)}>{pp(s.car05, 3)}</td></tr>
            <tr><th>Abnormal volume</th><td>{s.volumeRatio ? s.volumeRatio.toFixed(2) + "×" : "—"}</td></tr>
          </tbody>
        </table>
      )}
    </div>
  );
}
