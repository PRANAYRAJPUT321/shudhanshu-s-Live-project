import type { EventRow } from "@/components/DataProvider";

export function downloadCsv(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function studyCsvRows(rows: EventRow[]) {
  return rows.map(({ filing: f, study: s, sessionState, reactionSession, mappingRule, confounded }) => ({
    announcement_id: f.announcement_id, symbol: f.symbol, company_name: f.company_name, announcement_time_ist: f.announcement_time_ist,
    timing_bucket: f.timing_bucket, session_state: sessionState, reaction_session: reactionSession, mapping_rule: mappingRule,
    subject: f.subject, source_url: f.source_url, origin: f.origin, study_status: s.status, study_note: s.reason ?? "",
    baseline_date: s.baselineDate, reaction_date: s.reactionDate, pre_close: s.preClose, post_close: s.postClose, reaction_open: s.reactionOpen,
    raw_return_pct: s.rawReturn, opening_gap_pct: s.gapReturn, nifty_return_pct: s.benchReturn, market_adjusted_ar_pp: s.marketAdjAR,
    market_model_ar_pp: s.marketModelAR, alpha: s.alpha, beta: s.beta, car_0_1: s.car01, car_0_5: s.car05, volume_ratio: s.volumeRatio,
    impact: s.impact, same_session_filings: confounded, eligibility: f.research_eligibility ?? "",
  }));
}

