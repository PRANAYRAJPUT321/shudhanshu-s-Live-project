"use client";
import { useData } from "./DataProvider";

export function StatusBar() {
  const d = useData();
  return (
    <div className="status-stack">
      {d.loading && <div className="alert info"><span className="spinner" /> {d.loading}</div>}
      {d.error && <div className="alert error"><strong>Could not load data:</strong> {d.error}</div>}
      {d.notice && <div className={`alert ${d.source === "demo" ? "warn" : "info"}`}>{d.notice}</div>}
      {d.retrievedAt && !d.loading && (
        <div className="muted small">
          Data source: {d.source === "live" ? "NSE corporate announcements + Yahoo Finance daily prices" : d.source === "imported" ? "Imported CSV (this browser) + Yahoo Finance daily prices" : "Synthetic demo"} ·
          last refreshed {new Date(d.retrievedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
          {d.source !== "demo" && !d.bench && " · NIFTY 50 benchmark unavailable: abnormal returns not calculated"}
        </div>
      )}
    </div>
  );
}
