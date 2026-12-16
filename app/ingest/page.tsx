"use client";
import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
import { EXPORT_COLUMNS, REQUIRED_COLUMNS, OPTIONAL_COLUMNS, normaliseFilings, toCsv, upsertFilings, validateSourceColumns, type Eligibility, type Filing, type NormaliseResult } from "@/lib/ingestion";
import { appendBatch, clearStore, loadBatches, loadStore, saveStore, type BatchLog } from "@/lib/store";
import { downloadCsv } from "@/lib/exportCsv";
import { formatIst, type TimingBucket } from "@/lib/calendar";
import { useData } from "@/components/DataProvider";

const BUCKETS: (TimingBucket | "All")[] = ["All", "Pre-market", "During-market", "Post-market", "Unknown"];

export default function IngestPage() {
  const data = useData();
  const [fileName, setFileName] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [parseError, setParseError] = useState("");
  const [result, setResult] = useState<NormaliseResult | null>(null);
  const [store, setStore] = useState<Record<string, Filing>>({});
  const [batches, setBatches] = useState<BatchLog[]>([]);
  const [bucket, setBucket] = useState<(typeof BUCKETS)[number]>("All");
  const [msg, setMsg] = useState("");

  useEffect(() => { setStore(loadStore()); setBatches(loadBatches()); }, []);

  const ingestText = (text: string, name: string) => {
    setFileName(name); setMsg(""); setParseError(""); setResult(null); setMissing([]);
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy" });
    if (parsed.errors.length && !parsed.data.length) { setParseError(parsed.errors[0].message); return; }
    const miss = validateSourceColumns(parsed.meta.fields ?? []);
    if (miss.length) { setMissing(miss); return; }
    setResult(normaliseFilings(parsed.data, "imported"));
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    f.text().then((t) => ingestText(t, f.name)).catch((e) => setParseError(String(e)));
  };

  const loadSample = async () => {
    const t = await fetch("/sample_filings.csv").then((r) => r.text());
    ingestText(t, "sample_filings.csv (synthetic demonstration rows)");
  };

  const save = () => {
    if (!result) return;
    const s = loadStore();
    const batchId = "B" + Date.now().toString(36).toUpperCase();
    const { inserted, updated } = upsertFilings(s, result.rows, batchId);
    saveStore(s); setStore({ ...s });
    const log: BatchLog = { batch_id: batchId, imported_at: new Date().toISOString(), file_name: fileName, input_rows: result.inputRows, valid_rows: result.validRows, inserted, updated };
    appendBatch(log); setBatches(loadBatches());
    setMsg(`Saved ${result.validRows} valid rows (${inserted} new, ${updated} updated by announcement_id). Rows with issues were not saved.`);
  };

  const setElig = (id: string, e: Eligibility, reason: string) => {
    const s = loadStore();
    if (!s[id]) return;
    s[id] = { ...s[id], research_eligibility: e, eligibility_reason: reason };
    saveStore(s); setStore({ ...s });
  };

  const stored = useMemo(() => Object.values(store).filter((r) => bucket === "All" || r.timing_bucket === bucket)
    .sort((a, b) => (b.announcement_ms ?? 0) - (a.announcement_ms ?? 0)), [store, bucket]);

  return (
    <main className="main">
      <section className="hero card">
        <div className="eyebrow">TimingEffect · data intake</div>
        <h1>Filing ingestion &amp; validation</h1>
        <p className="lead">Import announcements from CSV, check schema, normalise symbols and timestamps to IST, assign timing buckets, flag duplicate IDs, then save only valid rows. Validation is structural; it does not authenticate a filing.</p>
      </section>

      <section className="card">
        <h3>1 · Import</h3>
        <p className="muted small">Required columns: <code>{REQUIRED_COLUMNS.join(", ")}</code>. Optional: <code>{OPTIONAL_COLUMNS.join(", ")}</code>, <code>details</code>. Timezone-naive timestamps are read as IST.</p>
        <div className="row gap wrap">
          <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />
          <button className="btn" onClick={loadSample}>Load synthetic sample</button>
          <a className="btn ghost" href="/sample_filings.csv" download>Download CSV template</a>
        </div>
        {parseError && <div className="alert error">Could not read file: {parseError}</div>}
        {missing.length > 0 && <div className="alert error">Missing required column(s): <strong>{missing.join(", ")}</strong>. Import stopped.</div>}
      </section>

      {result && (
        <section className="card">
          <h3>2 · Review — {fileName}</h3>
          <div className="kpis four">
            <div className="kpi card"><div className="kpi-label">Input rows</div><div className="kpi-value">{result.inputRows}</div></div>
            <div className="kpi card"><div className="kpi-label">Valid rows</div><div className="kpi-value pos">{result.validRows}</div></div>
            <div className="kpi card"><div className="kpi-label">Rows with issues</div><div className={`kpi-value ${result.issueRows ? "neg" : ""}`}>{result.issueRows}</div></div>
            <div className="kpi card"><div className="kpi-label">Duplicate IDs in upload</div><div className="kpi-value">{result.duplicateIds}</div></div>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Valid</th><th>ID</th><th>Symbol</th><th>Company</th><th>Time (IST)</th><th>Bucket</th><th>Session state</th><th>Subject</th><th>Validation message</th></tr></thead>
              <tbody>
                {result.rows.map((r, i) => (
                  <tr key={i} className={r.is_valid ? "" : "bad"}>
                    <td>{r.is_valid ? "✓" : "✗"}</td><td className="mono small">{r.announcement_id}</td><td>{r.symbol}</td><td>{r.company_name}</td>
                    <td className="nowrap">{formatIst(r.announcement_ms)}</td><td>{r.timing_bucket}</td><td>{r.session_state}</td>
                    <td className="subject">{r.subject}</td><td className="small">{r.validation_message}{r.boundary_review ? " · boundary review" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row gap mt">
            <button className="btn primary" disabled={!result.validRows} onClick={save}>Save {result.validRows} valid rows</button>
            {msg && <span className="pos">{msg}</span>}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h3>3 · Stored filings ({Object.keys(store).length})</h3>
          <div className="row gap-s wrap">
            <select value={bucket} onChange={(e) => setBucket(e.target.value as typeof bucket)}>{BUCKETS.map((b) => <option key={b}>{b}</option>)}</select>
            <button className="btn" disabled={!stored.length} onClick={() => downloadCsv("timingeffect_filings.csv", toCsv(stored as unknown as Record<string, unknown>[], EXPORT_COLUMNS as string[]))}>Export CSV</button>
            <button className="btn" onClick={() => { data.setSource("imported"); }}>Analyse in dashboard</button>
            <button className="btn danger" disabled={!Object.keys(store).length} onClick={() => { if (confirm("Delete all stored filings in this browser?")) { clearStore(); setStore({}); setBatches([]); } }}>Clear</button>
          </div>
        </div>
        <p className="muted small">Stored in this browser (localStorage) and keyed by announcement_id — re-importing the same ID updates the row. Set a research-eligibility state for each event (report §11.3).</p>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>ID</th><th>Symbol</th><th>Time (IST)</th><th>Bucket</th><th>Session</th><th>Subject</th><th>Eligibility</th><th>Reason</th><th>Source</th></tr></thead>
            <tbody>
              {stored.map((r) => (
                <tr key={r.announcement_id}>
                  <td className="mono small">{r.announcement_id}</td><td>{r.symbol}</td><td className="nowrap">{formatIst(r.announcement_ms)}</td><td>{r.timing_bucket}</td><td>{r.session_state}</td>
                  <td className="subject">{r.subject}</td>
                  <td>
                    <select value={r.research_eligibility ?? "Provisional"} onChange={(e) => setElig(r.announcement_id, e.target.value as Eligibility, r.eligibility_reason ?? "")}>
                      {["Verified", "Provisional", "Excluded"].map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </td>
                  <td><input className="reason" defaultValue={r.eligibility_reason ?? ""} onBlur={(e) => setElig(r.announcement_id, r.research_eligibility ?? "Provisional", e.target.value)} /></td>
                  <td><a href={r.source_url} target="_blank" rel="noreferrer">Open</a></td>
                </tr>
              ))}
              {!stored.length && <tr><td colSpan={9} className="muted center">No stored filings yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>Import batch history</h3>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Batch</th><th>Imported</th><th>File</th><th className="r">Input</th><th className="r">Valid</th><th className="r">Inserted</th><th className="r">Updated</th></tr></thead>
            <tbody>
              {batches.map((b) => <tr key={b.batch_id}><td className="mono">{b.batch_id}</td><td>{new Date(b.imported_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td><td>{b.file_name}</td><td className="r">{b.input_rows}</td><td className="r">{b.valid_rows}</td><td className="r">{b.inserted}</td><td className="r">{b.updated}</td></tr>)}
              {!batches.length && <tr><td colSpan={7} className="muted center">No imports yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
