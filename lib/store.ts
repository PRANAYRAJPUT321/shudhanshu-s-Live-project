/** Browser persistence (replaces the local SQLite file: Vercel has no writable disk). */
import type { Filing, Eligibility } from "./ingestion.ts";

const KEY = "filinglens.filings.v1";
const BATCH_KEY = "filinglens.batches.v1";

export interface BatchLog { batch_id: string; imported_at: string; file_name: string; input_rows: number; valid_rows: number; inserted: number; updated: number }

const hasWindow = () => typeof window !== "undefined" && !!window.localStorage;

export function loadStore(): Record<string, Filing> {
  if (!hasWindow()) return {};
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; }
}
export function saveStore(store: Record<string, Filing>) {
  if (hasWindow()) localStorage.setItem(KEY, JSON.stringify(store));
}
export function loadBatches(): BatchLog[] {
  if (!hasWindow()) return [];
  try { return JSON.parse(localStorage.getItem(BATCH_KEY) ?? "[]"); } catch { return []; }
}
export function appendBatch(b: BatchLog) {
  if (hasWindow()) localStorage.setItem(BATCH_KEY, JSON.stringify([b, ...loadBatches()].slice(0, 200)));
}
export function setEligibility(id: string, e: Eligibility, reason: string) {
  const s = loadStore();
  if (s[id]) { s[id].research_eligibility = e; s[id].eligibility_reason = reason; saveStore(s); }
}
export function clearStore() {
  if (hasWindow()) { localStorage.removeItem(KEY); localStorage.removeItem(BATCH_KEY); }
}
