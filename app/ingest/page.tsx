"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { EXPORT_COLUMNS, REQUIRED_COLUMNS, OPTIONAL_COLUMNS, normaliseFilings, toCsv, upsertFilings, validateSourceColumns, type Eligibility, type Filing, type NormaliseResult } from "@/lib/ingestion";
import { appendBatch, clearStore, loadBatches, loadStore, saveStore, type BatchLog } from "@/lib/store";
import { downloadCsv } from "@/lib/exportCsv";
import { formatIst } from "@/lib/calendar";
import { useData } from "@/components/DataProvider";
import { Kpi, TimingChip } from "@/components/ui";

const BUCKETS = ["All", "Pre-market", "During-market", "Post-market", "Non-trading day", "Unknown"] as const;
const PAGE = 50;

export default function IngestPage() {
  const data = useData();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [fileName, setFileName] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [parseError, setParseError] = useState("");
  const [result, setResult] = useState<NormaliseResult | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [store, setStore] = useState<Record<string, Filing>>({});
  const [batches, setBatches] = useState<BatchLog[]>([]);
  const [bucket, setBucket] = useState<(typeof BUCKETS)[number]>("All");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [msg, setMsg] = useState("");

  useEffect(() => { setStore(loadStore()); setBatches(loadBatches()); }, []);

  const ingestText = (text: string, name: string) => {
    setFileName(name); setMsg(""); setParseError(""); setResult(null); setMissing([]);
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy" });
    if (!parsed.meta.fields?.length) { setParseError(parsed.errors[0]?.message ?? "The file has no header row."); return; }
    const miss = validateSourceColumns(parsed.meta.fields);
    if (miss.length) { setMissing(miss); return; }
    if (!parsed.data.length) { setParseError("The file has a header but no data rows."); return; }
    setResult(normaliseFilings(parsed.data, "imported"));
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") { setParseError(`"${f.name}" is not a CSV file.`); return; }
    f.text().then((t) => ingestText(t, f.name)).catch((e) => setParseError(String(e)));
  };

  const loadSample = async () => {
    const t = await fetch("/sample_filings.csv").then((r) => r.text());
    ingestText(t, "sample_filings.csv (synthetic demonstration rows)");
  };

  const refresh = () => { setStore(loadStore()); setBatches(loadBatches()); };

  const save = () => {
    if (!result) return;
    const s = loadStore();
    const batchId = "B" + Date.now().toString(36).toUpperCase();
    const { inserted, updated } = upsertFilings(s, result.rows, batchId);
    saveStore(s);
    appendBatch({ batch_id: batchId, imported_at: new Date().toISOString(), file_name: fileName, input_rows: result.inputRows, valid_rows: result.validRows, inserted, updated });
    refresh();
    setMsg(`Saved ${result.validRows} valid rows: ${inserted} new, ${updated} updated (matched by announcement_id). ${result.issueRows} row(s) with issues were not saved.`);
  };

  const setElig = (id: string, e: Eligibility, reason: string) => {
    const s = loadStore();
    if (!s[id]) return;
    s[id] = { ...s[id], research_eligibility: e, eligibility_reason: reason };
    saveStore(s); setStore({ ...s });
  };
  const remove = (id: string) => { const s = loadStore(); delete s[id]; saveStore(s); setStore({ ...s }); };

  const analyse = () => { data.setOpts({ source: "imported" }); router.push("/"); };

  const storedAll = useMemo(() => Object.values(store).sort((a, b) => (b.announcement_ms ?? 0) - (a.announcement_ms ?? 0)), [store]);
  const stored = storedAll.filter((r) => (bucket === "All" || r.session_state === bucket) &&
    (!q || `${r.symbol} ${r.company_name} ${r.subject}`.toLowerCase().includes(q.toLowerCase())));
  const eligCounts = storedAll.reduce<Record<string, number>>((m, r) => { const k = r.research_eligibility ?? "Provisional"; m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const reviewRows = result ? (onlyIssues ? result.rows.filter((r) => !r.is_valid) : result.rows) : [];

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">TimingEffect · data intake</div>
        <h1>My dataset &amp; CSV import</h1>
        <p className="lead">
          Build a research dataset you control. Import announcements from CSV, or save live NSE filings from the dashboard. Each row is checked for schema,
          symbol and IST timestamp, then given a timing bucket and a duplicate-ID check. Only valid rows are saved. Validation is structural only; it does not prove a filing is genuine.
        </p>
      </section>

      <section className="card">
        <h2>1 · Import a CSV</h2>
        <div
          className={`dropzone ${drag ? "drag" : ""}`} role="button" tabIndex={0}
          onClick={() => fileInput.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]); }}>
          <div className="dz-icon" aria-hidden>⇪</div>
          <div><strong>Drop a CSV file here</strong> or click to choose</div>
          <div className="muted small">Required: <code>{REQUIRED_COLUMNS.join(", ")}</code> · Optional: <code>{[...OPTIONAL_COLUMNS, "details"].join(", ")}</code></div>
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <div className="row gap-s wrap mt">
          <button className="btn" onClick={loadSample}>Try the synthetic sample</button>
          <a className="btn ghost" href="/sample_filings.csv" download>Download CSV template</a>
          <span className="muted small">Timestamps: <code>2026-10-16 08:40</code>, <code>16-Oct-2026 08:40:00</code>, <code>2026-10-16T03:10:00Z</code>. Timestamps without a timezone are read as IST.</span>
        </div>
        {parseError && <div className="alert error">Could not read file: {parseError}</div>}
        {missing.length > 0 && <div className="alert error">Missing required column(s): <strong>{missing.join(", ")}</strong>. Import stopped. Download the template to see the expected headers.</div>}
      </section>

      {result && (
        <section className="card">
          <div className="card-head">
            <h2>2 · Review: {fileName}</h2>
            <label className="check"><input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Show only rows with issues</label>
          </div>
          <div className="kpis four">
            <Kpi label="Input rows" value={String(result.inputRows)} />
            <Kpi label="Valid rows" value={String(result.validRows)} valueTone="pos" />
            <Kpi label="Rows with issues" value={String(result.issueRows)} valueTone={result.issueRows ? "neg" : ""} />
            <Kpi label="Duplicate IDs in upload" value={String(result.duplicateIds)} />
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Status</th><th>ID</th><th>Symbol</th><th>Company</th><th>Time (IST)</th><th>Bucket</th><th>Session state</th><th>Subject</th><th>Validation message</th></tr></thead>
              <tbody>
                {reviewRows.map((r, i) => (
                  <tr key={i} className={r.is_valid ? "" : "bad"}>
                    <td>{r.is_valid ? <span className="badge ok">Valid</span> : <span className="badge high">Issue</span>}</td>
                    <td className="mono small">{r.announcement_id}</td><td>{r.symbol || <span className="muted">—</span>}</td><td>{r.company_name}</td>
                    <td className="nowrap">{formatIst(r.announcement_ms)}</td><td>{r.timing_bucket}</td><td><TimingChip state={r.session_state} /></td>
                    <td className="subject"><span className="clamp">{r.subject}</span><div className="subject-meta"><a className="small" href={r.source_url} target="_blank" rel="noreferrer">Open filing ↗</a></div></td><td className="small">{r.validation_message}{r.boundary_review ? " · boundary review" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row gap mt wrap">
            <button className="btn primary" disabled={!result.validRows} onClick={save}>Save {result.validRows} valid rows to My dataset</button>
            {msg && <span className="pos">{msg}</span>}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>{result ? 3 : 2} · My dataset ({storedAll.length})</h2>
          <div className="row gap-s wrap">
            <button className="btn primary" disabled={!storedAll.length} onClick={analyse}>Analyse in dashboard →</button>
            <button className="btn" disabled={!stored.length} onClick={() => downloadCsv("timingeffect_filings.csv", toCsv(stored as unknown as Record<string, unknown>[], EXPORT_COLUMNS as string[]))}>Export CSV</button>
            <button className="btn danger" disabled={!storedAll.length} onClick={() => { if (confirm("Delete all saved filings in this browser? This cannot be undone.")) { clearStore(); refresh(); } }}>Clear all</button>
          </div>
        </div>
        <p className="muted small">
          Saved in this browser and keyed by announcement_id, so re-importing the same ID updates the row. Set a research-eligibility state for each event (report §11.3);
          &lsquo;Excluded&rsquo; events are dropped on the research page.
          {storedAll.length > 0 && <> Verified: <strong>{eligCounts.Verified ?? 0}</strong> · Provisional: <strong>{eligCounts.Provisional ?? 0}</strong> · Excluded: <strong>{eligCounts.Excluded ?? 0}</strong></>}
        </p>
        <div className="toolbar">
          <input className="search" type="search" aria-label="Search my dataset" placeholder="Search symbol, company, subject…" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
          <select aria-label="Session filter" value={bucket} onChange={(e) => { setBucket(e.target.value as typeof bucket); setShown(PAGE); }}>{BUCKETS.map((b) => <option key={b} value={b}>{b === "All" ? "All sessions" : b}</option>)}</select>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Symbol</th><th>Time (IST)</th><th>Session</th><th>Subject</th><th>Origin</th><th>Eligibility</th><th>Reason / note</th><th></th></tr></thead>
            <tbody>
              {stored.slice(0, shown).map((r) => (
                <tr key={r.announcement_id}>
                  <td className="company">{r.symbol}<div className="muted small">{r.company_name}</div></td>
                  <td className="nowrap">{formatIst(r.announcement_ms)}</td><td><TimingChip state={r.session_state} /></td>
                  <td className="subject"><span className="clamp">{r.subject}</span><div className="subject-meta"><a className="small" href={r.source_url} target="_blank" rel="noreferrer">Open filing ↗</a></div></td>
                  <td className="small">{r.origin === "live-nse" ? "Live NSE" : "CSV"}</td>
                  <td>
                    <select aria-label={`Eligibility for ${r.announcement_id}`} className={`elig ${(r.research_eligibility ?? "Provisional").toLowerCase()}`} value={r.research_eligibility ?? "Provisional"} onChange={(e) => setElig(r.announcement_id, e.target.value as Eligibility, r.eligibility_reason ?? "")}>
                      {["Verified", "Provisional", "Excluded"].map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </td>
                  <td><input className="reason" aria-label="Reason" defaultValue={r.eligibility_reason ?? ""} onBlur={(e) => e.target.value !== (r.eligibility_reason ?? "") && setElig(r.announcement_id, r.research_eligibility ?? "Provisional", e.target.value)} /></td>
                  <td><button className="icon-btn" aria-label={`Delete ${r.announcement_id}`} title="Delete" onClick={() => remove(r.announcement_id)}>✕</button></td>
                </tr>
              ))}
              {!stored.length && <tr><td colSpan={8} className="empty">{storedAll.length ? "No saved filings match." : "Nothing saved yet. Import a CSV above, or use “Save to my dataset” on the dashboard while in Live mode."}</td></tr>}
            </tbody>
          </table>
        </div>
        {stored.length > shown && <div className="center mt"><button className="btn" onClick={() => setShown((n) => n + PAGE)}>Show more ({stored.length - shown} remaining)</button></div>}
      </section>

      <section className="card">
        <h2>Import history</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Batch</th><th>Imported (IST)</th><th>Source</th><th className="r">Input</th><th className="r">Valid</th><th className="r">Inserted</th><th className="r">Updated</th></tr></thead>
            <tbody>
              {batches.map((b) => <tr key={b.batch_id}><td className="mono">{b.batch_id}</td><td>{new Date(b.imported_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</td><td>{b.file_name}</td><td className="r">{b.input_rows}</td><td className="r">{b.valid_rows}</td><td className="r">{b.inserted}</td><td className="r">{b.updated}</td></tr>)}
              {!batches.length && <tr><td colSpan={7} className="empty">No imports yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
