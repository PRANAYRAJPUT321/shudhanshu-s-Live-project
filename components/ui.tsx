"use client";
export const TIMING_COLORS: Record<string, string> = {
  "Pre-market": "#2563eb",
  "During-market": "#64748b",
  "Post-market": "#ea580c",
  "Non-trading day": "#7c3aed",
  Unknown: "#94a3b8",
};

export function Kpi({ label, value, foot, valueTone = "" }: { label: string; value: string; foot?: string; valueTone?: string }) {
  return (
    <div className="kpi card">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value ${valueTone}`}>{value}</div>
      {foot && <span className="pill" title={foot}>{foot}</span>}
    </div>
  );
}

export function ImpactBadge({ impact, large = false }: { impact: string; large?: boolean }) {
  const cls = impact === "High" ? "high" : impact === "Medium" ? "med" : impact === "Low" ? "low" : "na";
  return <span className={`badge ${cls} ${large ? "lg" : ""}`}>{large ? `${impact} impact` : impact}</span>;
}

export function TimingChip({ state }: { state: string }) {
  return <span className={`chip ${state.replace(/\s/g, "-").toLowerCase()}`}>{state}</span>;
}
