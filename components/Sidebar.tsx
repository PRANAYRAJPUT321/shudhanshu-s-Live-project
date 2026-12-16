"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PRESET_LABEL, useData, type Preset, type Source } from "./DataProvider";

const NAV = [
  ["/", "Dashboard"],
  ["/ingest", "Filing ingestion"],
  ["/research", "Timing research"],
  ["/methodology", "Methodology"],
] as const;

const SOURCES: [Source, string][] = [
  ["live", "Live NSE + Yahoo Finance"],
  ["imported", "My imported filings (CSV)"],
  ["demo", "Demo walkthrough"],
];

export function Sidebar() {
  const path = usePathname();
  const d = useData();
  return (
    <aside className="sidebar">
      <div className="brand">FilingLens</div>
      <div className="muted small">NSE disclosure impact desk · TimingEffect</div>
      <nav className="nav">
        {NAV.map(([href, label]) => (
          <Link key={href} href={href} className={path === href ? "active" : ""}>{label}</Link>
        ))}
      </nav>
      <hr />
      <h4>Data source</h4>
      {SOURCES.map(([v, label]) => (
        <label key={v} className="radio">
          <input type="radio" name="source" checked={d.source === v} onChange={() => d.setSource(v)} /> {label}
        </label>
      ))}
      <p className="muted small">
        Live mode uses public NSE filings and Yahoo Finance daily prices. Imported mode uses CSV records saved in this browser.
        Demo is clearly labelled synthetic data.
      </p>
      <h4>Filing period</h4>
      <select value={d.preset} onChange={(e) => d.setPreset(e.target.value as Preset)}>
        {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
      </select>
      {d.preset === "custom" && (
        <div className="row gap-s mt-s">
          <input type="date" value={d.range.from} onChange={(e) => d.setRange({ ...d.range, from: e.target.value })} />
          <input type="date" value={d.range.to} onChange={(e) => d.setRange({ ...d.range, to: e.target.value })} />
        </div>
      )}
      <div className="muted small mt-s">{d.range.from} → {d.range.to}</div>
      {d.source === "live" && (
        <>
          <h4>Max filings</h4>
          <select value={d.limit} onChange={(e) => d.setLimit(+e.target.value)}>
            {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} latest</option>)}
          </select>
        </>
      )}
      <button className="btn primary mt" onClick={d.load} disabled={!!d.loading}>{d.loading ? "Loading…" : "Apply timeline"}</button>
      <p className="muted small mt">
        Price impact = close before the reaction session vs. reaction-session close. Reaction session = same day for pre/during-market
        filings, next eligible trading day for post-market, weekend and holiday filings.
      </p>
    </aside>
  );
}
