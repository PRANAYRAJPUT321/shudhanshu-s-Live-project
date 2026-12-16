/**
 * Filing ingestion and validation workflow (report section 6, appendix A).
 * Port of the original ingestion.py: schema check -> normalisation -> timing bucket ->
 * row validation -> duplicate-ID check within upload.
 */
import { classifyTiming, mapSession, parseTimestamp, toIst, type SessionState, type TimingBucket } from "./calendar.ts";
import { sha256Hex } from "./sha256.ts";

export const REQUIRED_COLUMNS = ["symbol", "company_name", "announcement_time", "subject", "source_url"] as const;
export const OPTIONAL_COLUMNS = ["announcement_id", "source_exchange", "attachment_url"] as const;

export type Eligibility = "Verified" | "Provisional" | "Excluded";
export type DataOrigin = "imported" | "live-nse" | "demo";

export interface Filing {
  announcement_id: string;
  symbol: string;
  company_name: string;
  announcement_time: string; // raw value as supplied
  announcement_time_ist: string | null; // ISO with +05:30
  announcement_ms: number | null;
  timing_bucket: TimingBucket;
  session_state: SessionState;
  reaction_session: string | null;
  mapping_rule: string;
  boundary_review: boolean;
  subject: string;
  details?: string;
  source_url: string;
  source_exchange: string;
  attachment_url: string;
  is_valid: boolean;
  validation_message: string;
  duplicate_in_upload: boolean;
  imported_at_ist: string;
  origin: DataOrigin;
  research_eligibility?: Eligibility;
  eligibility_reason?: string;
  batch_id?: string;
}

export type RawRow = Record<string, unknown>;

/** Lower-case + trim header names so "Symbol " and "symbol" match. */
export function normaliseHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "_");
}

export function validateSourceColumns(columns: string[]): string[] {
  const have = new Set(columns.map(normaliseHeader));
  return REQUIRED_COLUMNS.filter((c) => !have.has(c));
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Deterministic fallback ID: SHA-256 of SYMBOL|raw time|subject|url, 16-hex prefix. */
export function makeAnnouncementId(symbol: string, rawTime: string, subject: string, url: string): string {
  return "TE-" + sha256Hex([symbol.toUpperCase(), rawTime, subject, url].join("|")).slice(0, 16);
}

export interface NormaliseResult {
  rows: Filing[];
  inputRows: number;
  validRows: number;
  issueRows: number;
  duplicateIds: number;
}

export function normaliseFilings(input: RawRow[], origin: DataOrigin = "imported", now = Date.now()): NormaliseResult {
  const seen = new Set<string>();
  const importedAt = toIst(now).iso;
  const rows: Filing[] = input.map((raw) => {
    const r: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) r[normaliseHeader(k)] = str(v);
    for (const c of [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS]) if (!(c in r)) r[c] = "";

    const symbol = r.symbol.toUpperCase();
    const ms = parseTimestamp(r.announcement_time);
    const mapping = mapSession(ms);
    const issues: string[] = [];
    if (!symbol) issues.push("symbol is blank");
    if (!r.company_name) issues.push("company_name is blank");
    if (!r.announcement_time) issues.push("announcement_time is missing");
    else if (ms === null) issues.push(`announcement_time "${r.announcement_time}" could not be parsed`);
    if (!r.subject) issues.push("subject is blank");
    if (!/^https?:\/\//i.test(r.source_url)) issues.push("source_url must start with http:// or https://");

    const id = r.announcement_id || makeAnnouncementId(symbol, r.announcement_time, r.subject, r.source_url);
    const duplicate = seen.has(id);
    if (duplicate) issues.push("announcement_id repeated earlier in this upload");
    seen.add(id);

    return {
      announcement_id: id,
      symbol,
      company_name: r.company_name,
      announcement_time: r.announcement_time,
      announcement_time_ist: ms === null ? null : toIst(ms).iso,
      announcement_ms: ms,
      timing_bucket: classifyTiming(ms),
      session_state: mapping.sessionState,
      reaction_session: mapping.reactionSession,
      mapping_rule: mapping.mappingRule,
      boundary_review: mapping.boundaryReview,
      subject: r.subject,
      details: r.details || undefined,
      source_url: r.source_url,
      source_exchange: r.source_exchange || "NSE",
      attachment_url: r.attachment_url,
      is_valid: issues.length === 0,
      validation_message: issues.length ? issues.join("; ") : "OK - structural checks passed (not source-authenticated)",
      duplicate_in_upload: duplicate,
      imported_at_ist: importedAt,
      origin,
    };
  });
  const validRows = rows.filter((r) => r.is_valid).length;
  return {
    rows,
    inputRows: rows.length,
    validRows,
    issueRows: rows.length - validRows,
    duplicateIds: rows.filter((r) => r.duplicate_in_upload).length,
  };
}

/** Insert-or-update keyed by announcement_id (report 6, step 6). Returns counts. */
export function upsertFilings(store: Record<string, Filing>, rows: Filing[], batchId: string) {
  let inserted = 0, updated = 0;
  for (const r of rows) {
    if (!r.is_valid) continue;
    const prev = store[r.announcement_id];
    if (prev) updated++; else inserted++;
    store[r.announcement_id] = {
      ...r,
      batch_id: batchId,
      research_eligibility: prev?.research_eligibility ?? "Provisional",
      eligibility_reason: prev?.eligibility_reason ?? (r.boundary_review ? "Timestamp within 5 min of a session boundary - review" : "Awaiting source verification"),
    };
  }
  return { inserted, updated };
}

export const EXPORT_COLUMNS: (keyof Filing)[] = [
  "announcement_id", "symbol", "company_name", "announcement_time", "announcement_time_ist", "timing_bucket",
  "session_state", "reaction_session", "mapping_rule", "subject", "source_url", "source_exchange", "attachment_url",
  "is_valid", "validation_message", "duplicate_in_upload", "imported_at_ist", "research_eligibility", "eligibility_reason", "batch_id",
];

export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(r[c])).join(","))].join("\n");
}
