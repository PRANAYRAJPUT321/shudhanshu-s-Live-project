"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { PRESET_LABEL, todayIst, useData, type Preset, type Source } from "./DataProvider";

const NAV = [
  ["/", "Dashboard", "▦"],
  ["/research", "Timing research", "∑"],
  ["/ingest", "My dataset & CSV import", "⇪"],
  ["/methodology", "Methodology", "ⓘ"],
] as const;

const SOURCES: [Source, string, string][] = [
  ["live", "Live NSE + Yahoo Finance", "Real filings fetched from NSE; daily prices from Yahoo Finance."],
  ["imported", "My dataset", "Filings you imported from CSV or saved from the live feed (stored in this browser)."],
  ["demo", "Demo walkthrough", "Fictional companies and simulated prices for a guided tour."],
];

export function Sidebar() {
  const path = usePathname();
  const d = useData();
  const o = d.opts;
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);

  return (
    <>
      <header className="mobilebar">
        <Link href="/" className="brand-s">FilingLens</Link>
        <button className="btn" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen((v) => !v)}>{open ? "Close" : "Menu & filters"}</button>
      </header>
      <aside id="sidebar" className={`sidebar ${open ? "open" : ""}`}>
        <div className="brand"><span className="logo" aria-hidden>◆</span> FilingLens</div>
        <div className="muted small">NSE disclosure impact desk</div>
        <nav className="nav" aria-label="Main">
          {NAV.map(([href, label, icon]) => (
            <Link key={href} href={href} className={path === href ? "active" : ""} aria-current={path === href ? "page" : undefined}>
              <span className="nav-ico" aria-hidden>{icon}</span>{label}
            </Link>
          ))}
        </nav>

        <div className="side-section">
          <h4>Data source</h4>
          <div role="radiogroup" aria-label="Data source">
            {SOURCES.map(([v, label, help]) => (
              <label key={v} className={`source-opt ${o.source === v ? "on" : ""}`}>
                <input type="radio" name="source" checked={o.source === v} onChange={() => d.setOpts({ source: v })} />
                <span><span className="strong">{label}</span><span className="muted small block">{help}</span></span>
              </label>
            ))}
          </div>
        </div>

        <div className="side-section">
          <h4>Filing period</h4>
          <select aria-label="Filing period" value={o.preset} onChange={(e) => d.setOpts({ preset: e.target.value as Preset })}>
            {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
          </select>
          <div className="date-row">
            <label><span className="muted small">From</span><input type="date" value={o.from} max={o.to} onChange={(e) => e.target.value && d.setOpts({ from: e.target.value })} /></label>
            <label><span className="muted small">To</span><input type="date" value={o.to} min={o.from} max={todayIst()} onChange={(e) => e.target.value && d.setOpts({ to: e.target.value })} /></label>
          </div>
        </div>

        {o.source === "live" && (
          <div className="side-section">
            <h4>Live queue</h4>
            <label className="field"><span className="muted small">Filings to analyse</span>
              <select aria-label="Filings to analyse" value={o.limit} onChange={(e) => d.setOpts({ limit: +e.target.value })}>
                {[25, 50, 100, 200, 300].map((n) => <option key={n} value={n}>{n} filings</option>)}
              </select>
            </label>
            <div className="seg three" role="radiogroup" aria-label="Selection">
              {([["balanced", "Balanced by timing"], ["spread", "Spread over period"], ["latest", "Latest first"]] as const).map(([m, l]) => (
                <button key={m} role="radio" aria-checked={o.mode === m} className={o.mode === m ? "on" : ""} onClick={() => d.setOpts({ mode: m })}>{l}</button>
              ))}
            </div>
            <p className="muted small mt-s mb-0">
              {o.mode === "balanced" ? "Equal share of pre-market, during-market, post-market and weekend filings. Best for the timing comparison, since pre-market filings are rare (under 1%)."
                : o.mode === "spread" ? "Evenly sampled across every day of the period (natural mix of timings)." : "The newest filings first (recent ones may still await their reaction close)."}
            </p>
            <label className="check mt-s"><input type="checkbox" checked={o.scope === "material"} onChange={(e) => d.setOpts({ scope: e.target.checked ? "material" : "all" })} /> Material events only <span className="muted small">(skip newspaper ads, trading-window notices, analyst-meet schedules…)</span></label>
            <label className="field"><span className="muted small">Announcement category</span>
              <select aria-label="Announcement category" value={o.category} onChange={(e) => d.setOpts({ category: e.target.value })}>
                <option value="">All categories</option>
                {o.category && !d.liveMeta?.categories.some((c) => c.name === o.category) && <option value={o.category}>{o.category}</option>}
                {(d.liveMeta?.categories ?? []).map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            </label>
            <label className="field"><span className="muted small">Keyword (company, symbol, subject)</span>
              <input className="text" placeholder="e.g. results, RELIANCE" value={o.q} onChange={(e) => d.setOpts({ q: e.target.value })} onKeyDown={(e) => e.key === "Enter" && d.load()} />
            </label>
          </div>
        )}

        <button className={`btn primary block mt ${d.dirty ? "pulse" : ""}`} onClick={d.load} disabled={!!d.loading}>
          {d.loading ? "Loading…" : d.dirty ? "Apply changes" : "Refresh data"}
        </button>
        {d.dirty && !d.loading && <p className="small warn-text mt-s">Settings changed: press Apply to reload.</p>}
        <p className="muted small mt">
          <strong>Price impact</strong> = close before the reaction session vs. reaction-session close. The reaction session is the same day for
          pre-/during-market filings and the next trading day for post-market, weekend and holiday filings.
        </p>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden />}
    </>
  );
}
