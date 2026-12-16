export const inr = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const signedInr = (v: number | null | undefined) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : (v >= 0 ? "+₹" : "-₹") + Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : (v >= 0 ? "+" : "") + v.toFixed(d) + "%";
export const pp = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : (v >= 0 ? "+" : "") + v.toFixed(d) + " pp";
export const num = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(d);
export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};
export const fmtP = (p: number) => (p < 0.001 ? "< 0.001" : p.toFixed(3));
export const tone = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? "" : v > 0 ? "pos" : v < 0 ? "neg" : "");
