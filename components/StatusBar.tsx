"use client";
import { useData } from "./DataProvider";

export function StatusBar() {
  const d = useData();
  const src = d.applied?.source;
  return (
    <div className="status-stack" aria-live="polite">
      {d.loading && (
        <div className="alert info">
          <span className="spinner" /> {d.loading}
          {d.progress !== null && <div className="progress"><div style={{ width: `${Math.round(d.progress * 100)}%` }} /></div>}
        </div>
      )}
      {d.error && (
        <div className="alert error">
          <strong>Could not load data.</strong> {d.error}
          <div className="mt-s"><button className="btn" onClick={d.load}>Retry</button></div>
        </div>
      )}
      {d.notice && !d.loading && <div className={`alert ${src === "demo" ? "warn" : "info"}`}>{d.notice}</div>}
      {d.retrievedAt && !d.loading && (
        <div className="muted small">
          Source: {src === "live" ? "NSE corporate announcements + Yahoo Finance daily prices" : src === "imported" ? "My dataset (this browser) + Yahoo Finance daily prices" : "Synthetic demo"} ·
          refreshed {new Date(d.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST
          {src !== "demo" && !d.bench && d.rows.length > 0 && " · NIFTY 50 benchmark unavailable, so abnormal returns are not calculated"}
        </div>
      )}
    </div>
  );
}
