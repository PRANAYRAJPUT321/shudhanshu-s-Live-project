"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useData, type EventRow } from "@/components/DataProvider";
import { PriceChart } from "@/components/PriceChart";
import { CarChart } from "@/components/CarChart";
import { StatusBar } from "@/components/StatusBar";
import { Kpi, ImpactBadge, TimingChip, TIMING_COLORS } from "@/components/ui";
import { formatIst } from "@/lib/calendar";
import { mean } from "@/lib/stats";
import { IMPACT_RULE } from "@/lib/eventStudy";
import { fmtDate, inr, num, pct, pp, signedInr, tone } from "@/lib/format";
import { toCsv, upsertFilings } from "@/lib/ingestion";
import { appendBatch, loadStore, saveStore } from "@/lib/store";
import { downloadCsv, studyCsvRows } from "@/lib/exportCsv";

const GROUPS = ["Pre-market", "During-market", "Post-market", "Non-trading day"] as const;
type SortKey = "time" | "company" | "change" | "ar" | "impact";
const IMPACT_RANK: Record<string, number> = { High: 3, Medium: 2, Low: 1, Pending: 0, "Not calculated": -1 };
const PAGE = 25;

export default function Dashboard() {
  const d = useData();
  const [query, setQuery] = useState("");
  const [timing, setTiming] = useState<string>("All");
  const [impact, setImpact] = useState<string>("All");
  const [onlyComplete, setOnlyComplete] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "time", dir: -1 });
  const [shown, setShown] = useState(PAGE);
  const [selectedId, setSelectedId] = useState<string>("");
  const [saved, setSaved] = useState<string>("");

  useEffect(() => {
    setShown(PAGE); setSaved("");
    if (!d.rows.some((r) => r.filing.announcement_id === selectedId)) {
      const first = d.rows.find((r) => r.study.status === "Complete") ?? d.rows[0];
      setSelectedId(first?.filing.announcement_id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = d.rows.filter((r) => {
      if (onlyComplete && r.study.status !== "Complete") return false;
      if (timing !== "All" && r.sessionState !== timing) return false;
      if (impact !== "All" && r.study.impact !== impact) return false;
      return !q || [r.filing.symbol, r.filing.company_name, r.filing.subject].some((t) => t.toLowerCase().includes(q));
    });
    const val = (r: EventRow): number | string => {
      switch (sort.key) {
        case "company": return r.filing.company_name.toLowerCase();
        case "change": return r.study.rawReturn ?? -Infinity;
        case "ar": return r.study.marketAdjAR ?? -Infinity;
        case "impact": return IMPACT_RANK[r.study.impact] * 1000 + Math.abs(r.study.marketAdjAR ?? r.study.rawReturn ?? 0);
        default: return r.filing.announcement_ms ?? 0;
      }
    };
    return [...rows].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  }, [d.rows, query, timing, impact, onlyComplete, sort]);

  const complete = d.rows.filter((r) => r.study.status === "Complete");
  const avgMove = complete.length ? mean(complete.map((r) => r.study.rawReturn!)) : null;
  const withAr = complete.filter((r) => r.study.marketAdjAR != null);
  const avgAbsAr = withAr.length ? mean(withAr.map((r) => Math.abs(r.study.marketAdjAR!))) : null;
  const high = complete.filter((r) => r.study.impact === "High").length;
  const companies = new Set(d.rows.map((r) => r.filing.symbol)).size;
  const pending = d.rows.filter((r) => r.study.status === "Pending").length;

  const selIdx = filtered.findIndex((r) => r.filing.announcement_id === selectedId);
  const selected = d.rows.find((r) => r.filing.announcement_id === selectedId);
  const select = (id: string, scroll = true) => {
    setSelectedId(id);
    if (scroll) requestAnimationFrame(() => document.getElementById("event-study")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const saveToDataset = () => {
    const s = loadStore();
    const batch = "L" + Date.now().toString(36).toUpperCase();
    const rows = filtered.map((r) => r.filing).filter((f) => f.is_valid);
    const { inserted, updated } = upsertFilings(s, rows, batch);
    saveStore(s);
    appendBatch({ batch_id: batch, imported_at: new Date().toISOString(), file_name: `Live NSE ${d.applied?.from} → ${d.applied?.to}`, input_rows: rows.length, valid_rows: rows.length, inserted, updated });
    setSaved(`Saved ${rows.length} filings to My dataset (${inserted} new, ${updated} updated).`);
  };

  const sortHead = (key: SortKey, label: string, right = false) => (
    <th className={right ? "r" : ""} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button className="th-btn" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "company" ? 1 : -1 }))}>
        {label}<span className="sort-ind">{sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  const initialLoading = !!d.loading && !d.rows.length;

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">Portfolio event intelligence</div>
        <h1>NSE announcement monitor</h1>
        <p className="lead">
          Live filings, observed price reaction and focused event analysis. Research question: <em>does announcement timing
          (pre-market, during market hours, or post-market) change the short-term stock-price reaction?</em>
        </p>
      </section>

      <StatusBar />

      <div className="kpis five">
        <Kpi label="Total announcements" value={initialLoading ? "…" : d.rows.length.toLocaleString("en-IN")} foot={d.applied?.source === "live" ? `of ${d.liveMeta?.total.toLocaleString("en-IN") ?? "—"} NSE filings` : d.applied?.source === "demo" ? "synthetic demo" : "my dataset"} />
        <Kpi label="Companies covered" value={initialLoading ? "…" : String(companies)} foot="NSE-listed companies" />
        <Kpi label="Avg. post-filing move" value={pct(avgMove)} foot="baseline → reaction close" valueTone={tone(avgMove)} />
        <Kpi label="Completed price studies" value={initialLoading ? "…" : String(complete.length)} foot={pending ? `${pending} awaiting next close` : `avg |AR| ${avgAbsAr === null ? "—" : avgAbsAr.toFixed(2) + " pp"}`} />
        <Kpi label="High-impact events" value={initialLoading ? "…" : String(high)} foot="among completed studies" />
      </div>

      <TimingSnapshot rows={complete} />

      <section className="card" aria-labelledby="tbl-h">
        <div className="card-head">
          <h2 id="tbl-h">Recent announcements &amp; market reaction</h2>
          <div className="row gap-s wrap">
            <button className="btn" disabled={!filtered.length} onClick={() => downloadCsv("filinglens_event_study.csv", toCsv(studyCsvRows(filtered), Object.keys(studyCsvRows(filtered)[0])))}>Export CSV</button>
            {d.applied?.source === "live" && <button className="btn" disabled={!filtered.length} onClick={saveToDataset} title="Keep these filings for research, even after NSE's live window moves on">Save to my dataset</button>}
          </div>
        </div>
        {saved && <div className="alert ok">{saved} <Link href="/ingest">Open My dataset →</Link></div>}
        <div className="toolbar">
          <input className="search" type="search" aria-label="Search announcements" placeholder="Search company, symbol or subject…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips" role="group" aria-label="Timing filter">
            {["All", ...GROUPS].map((g) => (
              <button key={g} className={`chip-btn ${timing === g ? "on" : ""}`} onClick={() => setTiming(g)} aria-pressed={timing === g}>
                {g !== "All" && <i className="dotc" style={{ background: TIMING_COLORS[g] }} />}{g}
              </button>
            ))}
          </div>
          <select aria-label="Impact filter" value={impact} onChange={(e) => setImpact(e.target.value)}>
            {["All", "High", "Medium", "Low", "Pending", "Not calculated"].map((i) => <option key={i} value={i}>{i === "All" ? "All impact levels" : i}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={onlyComplete} onChange={(e) => setOnlyComplete(e.target.checked)} /> Price-confirmed only</label>
        </div>
        <p className="muted small">
          Showing {Math.min(shown, filtered.length)} of {filtered.length} filings ({complete.length} completed price studies). Click a row to open its event study.
          Filings join the price view once the real reaction-session close is available.
        </p>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                {sortHead("company", "Company")}
                {sortHead("time", "Announced (IST)")}
                <th>Timing</th>
                <th className="r">Pre-filing<br />close</th>
                <th className="r">Post-filing<br />close</th>
                {sortHead("change", "Change %", true)}
                {sortHead("ar", "AR vs NIFTY", true)}
                {sortHead("impact", "Impact")}
                <th>Announcement</th>
              </tr>
            </thead>
            <tbody>
              {initialLoading && Array.from({ length: 6 }, (_, i) => <tr key={i} className="skeleton-row"><td colSpan={9}><span className="skeleton" /></td></tr>)}
              {filtered.slice(0, shown).map((r) => {
                const s = r.study, f = r.filing;
                return (
                  <tr key={f.announcement_id} className={`clickable ${f.announcement_id === selectedId ? "sel" : ""}`} tabIndex={0}
                    onClick={() => select(f.announcement_id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select(f.announcement_id))}>
                    <td className="company">{f.company_name}<div className="muted small">{f.symbol}</div></td>
                    <td className="nowrap">{fmtDate(f.announcement_time_ist)}<div className="muted small">{f.announcement_time_ist?.slice(11, 16)} IST</div></td>
                    <td><TimingChip state={r.sessionState} /></td>
                    <td className="r">{inr(s.preClose)}</td>
                    <td className="r">{s.status === "Complete" ? inr(s.postClose) : <span className="muted">{s.status}</span>}<div className="muted small">{fmtDate(s.reactionDate ?? r.reactionSession)}</div></td>
                    <td className={`r ${tone(s.rawReturn)}`}>{pct(s.rawReturn)}</td>
                    <td className={`r ${tone(s.marketAdjAR)}`}>{pp(s.marketAdjAR)}</td>
                    <td><ImpactBadge impact={s.impact} /></td>
                    <td className="subject" title={f.subject}>
                      <span className="clamp">{f.subject}</span>
                      <div className="subject-meta">
                        {f.origin === "demo" ? <span className="muted small">demo record</span> : <a className="small" href={f.source_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Open filing ↗</a>}
                        {r.confounded > 0 && <span className="badge warn" title="Other filings by this company map to the same reaction session">+{r.confounded} same session</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!initialLoading && !filtered.length && (
                <tr><td colSpan={9} className="empty">{d.rows.length ? "No filings match these filters." : d.error ? "No data loaded. See the message above." : "No filings for this selection."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > shown && (
          <div className="center mt"><button className="btn" onClick={() => setShown((n) => n + PAGE * 2)}>Show more ({filtered.length - shown} remaining)</button></div>
        )}
      </section>

      <section className="card" id="event-study" aria-labelledby="es-h">
        <div className="card-head">
          <h2 id="es-h">Event study analysis</h2>
          <div className="row gap-s wrap">
            <select aria-label="Choose announcement" className="wide-select" value={selectedId} onChange={(e) => select(e.target.value, false)}>
              {d.rows.map((r) => (
                <option key={r.filing.announcement_id} value={r.filing.announcement_id}>
                  {r.filing.symbol} · {fmtDate(r.filing.announcement_time_ist)} · {r.filing.subject.slice(0, 50)}{r.study.status !== "Complete" ? ` (${r.study.status})` : ""}
                </option>
              ))}
            </select>
            <button className="btn" aria-label="Previous announcement" disabled={selIdx <= 0} onClick={() => select(filtered[selIdx - 1].filing.announcement_id, false)}>‹ Prev</button>
            <button className="btn" aria-label="Next announcement" disabled={selIdx < 0 || selIdx >= filtered.length - 1} onClick={() => select(filtered[selIdx + 1].filing.announcement_id, false)}>Next ›</button>
          </div>
        </div>
        {selected ? <EventStudy row={selected} /> : <p className="muted">{d.loading ? "Loading…" : "Select an announcement from the table above."}</p>}
      </section>
    </main>
  );
}

function TimingSnapshot({ rows }: { rows: EventRow[] }) {
  const stats = GROUPS.map((g) => {
    const x = rows.filter((r) => r.sessionState === g && r.study.marketAdjAR != null).map((r) => r.study.marketAdjAR!);
    return { g, n: x.length, absAr: x.length ? mean(x.map(Math.abs)) : null, ar: x.length ? mean(x) : null };
  });
  const max = Math.max(0.5, ...stats.map((s) => s.absAr ?? 0));
  return (
    <section className="card" aria-labelledby="snap-h">
      <div className="card-head">
        <h2 id="snap-h">Timing snapshot <span className="muted small normal">· average reaction size by when the filing was published</span></h2>
        <Link className="btn" href="/research">Full statistical analysis →</Link>
      </div>
      <div className="snapshot">
        {stats.map((s) => (
          <div key={s.g} className="snap-row">
            <div className="snap-label"><TimingChip state={s.g} /><span className="muted small">n = {s.n}</span></div>
            <div className="snap-bar-wrap" aria-label={`${s.g}: average absolute abnormal return ${s.absAr?.toFixed(2) ?? "not available"} percentage points`}>
              <div className="snap-bar" style={{ width: `${((s.absAr ?? 0) / max) * 100}%`, background: TIMING_COLORS[s.g] }} />
            </div>
            <div className="snap-val">{s.absAr === null ? <span className="muted small">no completed events</span> : <><strong>{s.absAr.toFixed(2)} pp</strong><span className={`small ${tone(s.ar)}`}>avg AR {pp(s.ar)}</span></>}</div>
          </div>
        ))}
      </div>
      <p className="muted small mt-s">Bar = mean |market-adjusted abnormal return| (reaction size, direction ignored). Small groups are noisy, so use the research page for significance tests.</p>
    </section>
  );
}

function EventStudy({ row }: { row: EventRow }) {
  const d = useData();
  const [tab, setTab] = useState<"price" | "ar" | "details">("price");
  const f = row.filing, s = row.study;
  const stock = d.prices[f.symbol];
  return (
    <div className="study">
      <div className="study-head">
        <div>
          <div className="eyebrow">Selected announcement</div>
          <h3 className="mt-0">{f.company_name} <span className="muted">({f.symbol})</span></h3>
          <div className="row gap-s wrap"><TimingChip state={row.sessionState} /><span className="muted small">{formatIst(f.announcement_ms)} · {f.subject}</span></div>
        </div>
        <ImpactBadge impact={s.impact} large />
      </div>
      <div className="kpis four">
        <Kpi label="Pre-filing close" value={inr(s.preClose)} foot={s.baselineDate ? fmtDate(s.baselineDate) : "baseline"} />
        <Kpi label="Post-filing close" value={s.status === "Complete" ? inr(s.postClose) : s.status} foot={fmtDate(s.reactionDate ?? row.reactionSession)} />
        <Kpi label="Price move" value={signedInr(s.move)} foot="post minus pre close" valueTone={tone(s.move)} />
        <Kpi label="Price change" value={pct(s.rawReturn)} foot={`AR vs NIFTY ${pp(s.marketAdjAR)}`} valueTone={tone(s.rawReturn)} />
      </div>
      {s.reason && <div className={`alert ${s.status === "Complete" ? "warn" : "info"}`}>{s.reason}</div>}
      <div className="tabs" role="tablist">
        {([["price", "Price movement"], ["ar", "Abnormal returns"], ["details", "Company & filing details"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "price" && (
        <div className="grid-2-1">
          <div>
            <h4 className="mt-0">Stock price around the announcement · {f.symbol}</h4>
            {stock && !stock.error && row.reactionSession ? (
              <PriceChart stock={stock} bench={d.bench} baselineDate={s.baselineDate} reactionDate={s.reactionDate ?? row.reactionSession} />
            ) : <p className="muted">{stock?.error ?? "No price data loaded for this symbol."}</p>}
            <div className="card inner">
              <div className="eyebrow">Announcement detail</div>
              <div className="strong">{f.subject}</div>
              <p className="detail-text">{f.details || "No summary text supplied with this filing."}</p>
              {f.origin !== "demo" && <a href={f.source_url} target="_blank" rel="noreferrer">Open original filing ↗</a>}
            </div>
          </div>
          <div className="stack">
            <h4 className="mt-0">Key price metrics</h4>
            <Kpi label="Opening gap" value={pct(s.gapReturn)} foot="reaction open vs baseline close" valueTone={tone(s.gapReturn)} />
            <Kpi label="NIFTY 50, same window" value={pct(s.benchReturn)} foot="benchmark return" valueTone={tone(s.benchReturn)} />
            <Kpi label="Abnormal volume" value={s.volumeRatio ? s.volumeRatio.toFixed(2) + "×" : "—"} foot="vs prior 20-session average" />
            <div className="kpi card"><div className="kpi-label">How impact is labelled</div><p className="muted small mb-0">{IMPACT_RULE}</p></div>
          </div>
        </div>
      )}
      {tab === "ar" && (
        <div className="grid-2-1">
          <div>
            <h4 className="mt-0">Market-adjusted abnormal return path</h4>
            {row.path.length > 1 ? (
              <CarChart yLabel="Cumulative abnormal return, percentage points" series={[{ name: "CAR from k = −5 (pp)", color: "#1d4ed8", points: row.path.map((p) => ({ x: p.k, y: p.car })) }]} bars={row.path.map((p) => ({ x: p.k, y: p.ar }))} />
            ) : <p className="muted">Not enough price data around this event yet.</p>}
            <p className="muted small">Bars: daily stock return minus NIFTY 50 return. Line: their running sum (CAR). A jump at k = 0 that persists suggests the market priced in the news; a reversal suggests overreaction.</p>
          </div>
          <table className="kv">
            <tbody>
              <tr><th>Simple return</th><td className={tone(s.rawReturn)}>{pct(s.rawReturn, 3)}</td></tr>
              <tr><th>Opening gap</th><td className={tone(s.gapReturn)}>{pct(s.gapReturn, 3)}</td></tr>
              <tr><th>NIFTY 50 return</th><td>{pct(s.benchReturn, 3)}</td></tr>
              <tr><th>Market-adjusted AR</th><td className={tone(s.marketAdjAR)}>{pp(s.marketAdjAR, 3)}</td></tr>
              <tr><th>Market model α, β</th><td>{s.alpha === undefined ? "Needs 60+ estimation sessions" : `α ${num(s.alpha, 4)}, β ${num(s.beta, 3)}`}</td></tr>
              <tr><th>Market-model AR</th><td className={tone(s.marketModelAR)}>{pp(s.marketModelAR, 3)}</td></tr>
              <tr><th>CAR [0, +1]</th><td className={tone(s.car01)}>{pp(s.car01, 3)}</td></tr>
              <tr><th>CAR [0, +5]</th><td className={tone(s.car05)}>{pp(s.car05, 3)}</td></tr>
              <tr><th>Abnormal volume</th><td>{s.volumeRatio ? s.volumeRatio.toFixed(2) + "×" : "—"}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {tab === "details" && (
        <table className="kv">
          <tbody>
            <tr><th>Announcement ID</th><td className="mono">{f.announcement_id}</td></tr>
            <tr><th>Company / symbol</th><td>{f.company_name} ({f.symbol})</td></tr>
            <tr><th>Raw timestamp (as supplied)</th><td>{f.announcement_time}</td></tr>
            <tr><th>Parsed time (IST)</th><td>{formatIst(f.announcement_ms)}</td></tr>
            <tr><th>Timing bucket (clock rule)</th><td>{f.timing_bucket}</td></tr>
            <tr><th>Session state (calendar-aware)</th><td>{row.sessionState}</td></tr>
            <tr><th>Reaction-session mapping</th><td>{row.mappingRule}</td></tr>
            <tr><th>Baseline → reaction close</th><td>{fmtDate(s.baselineDate)} → {fmtDate(s.reactionDate)}</td></tr>
            <tr><th>Boundary review</th><td>{f.boundary_review ? "Yes: within 5 minutes of 09:15 or 15:30" : "No"}</td></tr>
            <tr><th>Same-session filings</th><td>{row.confounded ? `${row.confounded} other filing(s) by ${f.symbol} map to the same session (possible confounding)` : "None in the loaded set"}</td></tr>
            <tr><th>Filing source</th><td>{f.origin === "demo" ? "Synthetic demo record" : <a href={f.source_url} target="_blank" rel="noreferrer">{f.source_url}</a>}</td></tr>
            <tr><th>Price source</th><td>{stock?.source ?? "—"}</td></tr>
            <tr><th>Validation</th><td>{f.validation_message}</td></tr>
          </tbody>
        </table>
      )}
    </div>
  );
}
