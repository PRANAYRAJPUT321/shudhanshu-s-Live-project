/**
 * Timing classification and NSE trading-calendar treatment.
 *
 * Report sections 7.1-7.4:
 *  - Pre-market    : before 09:15 IST
 *  - During-market : 09:15:00 through 15:30:00 IST inclusive
 *  - Post-market   : after 15:30:00 IST
 *  - Unknown       : timestamp missing / invalid
 * plus a calendar-aware "session state" that marks weekends and exchange
 * holidays as Non-trading day and maps each event to its first reaction session.
 *
 * All IST values are handled as plain wall-clock parts (IST has no DST, UTC+05:30).
 */

export type TimingBucket = "Pre-market" | "During-market" | "Post-market" | "Unknown";
export type SessionState = TimingBucket | "Non-trading day";

export const MARKET_OPEN_SECONDS = 9 * 3600 + 15 * 60; // 09:15:00
export const MARKET_CLOSE_SECONDS = 15 * 3600 + 30 * 60; // 15:30:00
const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * NSE equity-segment trading holidays (weekday closures).
 * Source: NSE holiday circulars. Verify against the current NSE circular before
 * research use. When live price data is loaded, the price series itself is used
 * as the authoritative list of sessions (see `TradingCalendar`).
 */
export const NSE_HOLIDAYS: Record<string, string> = {
  // 2025
  "2025-02-26": "Mahashivratri",
  "2025-03-14": "Holi",
  "2025-03-31": "Id-Ul-Fitr (Ramadan Eid)",
  "2025-04-10": "Shri Mahavir Jayanti",
  "2025-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2025-04-18": "Good Friday",
  "2025-05-01": "Maharashtra Day",
  "2025-08-15": "Independence Day",
  "2025-08-27": "Ganesh Chaturthi",
  "2025-10-02": "Mahatma Gandhi Jayanti / Dussehra",
  "2025-10-21": "Diwali Laxmi Pujan (Muhurat session only)",
  "2025-10-22": "Diwali Balipratipada",
  "2025-11-05": "Prakash Gurpurb Sri Guru Nanak Dev",
  "2025-12-25": "Christmas",
  // 2026
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-26": "Shri Ram Navami",
  "2026-03-31": "Shri Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-02": "Mahatma Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-10": "Diwali Balipratipada",
  "2026-11-24": "Prakash Gurpurb Sri Guru Nanak Dev",
  "2026-12-25": "Christmas",
};

export interface IstParts {
  date: string; // YYYY-MM-DD
  seconds: number; // seconds since IST midnight
  iso: string; // YYYY-MM-DDTHH:MM:SS+05:30
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Convert an absolute instant to IST wall-clock parts. */
export function toIst(ms: number): IstParts {
  const d = new Date(ms + IST_OFFSET_MS);
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const h = d.getUTCHours(), m = d.getUTCMinutes(), s = d.getUTCSeconds();
  return { date, seconds: h * 3600 + m * 60 + s, iso: `${date}T${pad(h)}:${pad(m)}:${pad(s)}+05:30` };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parse an announcement timestamp. Timezone-aware strings are converted to IST;
 * timezone-naive strings are interpreted as IST (report 5.1 / 6 step 3).
 * Accepts ISO-like ("2026-10-16 10:56:12", "2026-10-16T10:56:12+00:00"),
 * NSE style ("16-Oct-2026 10:56:12") and "16/10/2026 10:56".
 * Returns the absolute epoch milliseconds or null if unparseable.
 */
export function parseTimestamp(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // ISO / "YYYY-MM-DD HH:MM[:SS][.fff][Z|±HH:MM]"
  let m = s.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (m) {
    const [, y, mo, d, h = "0", mi = "0", se = "0", tz] = m;
    return fromParts(+y, +mo, +d, +h, +mi, +se, tz);
  }
  // NSE: "16-Oct-2026 10:56:12" or "16-Oct-2026"
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (!mo) return null;
    return fromParts(+m[3], mo, +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7]);
  }
  // Day-first numeric: "16/10/2026 10:56[:12]"
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) return fromParts(+m[3], +m[2], +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7]);
  return null;
}

function fromParts(y: number, mo: number, d: number, h: number, mi: number, s: number, tz?: string): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  let offsetMin = 330; // naive => IST
  if (tz) {
    if (tz.toUpperCase() === "Z") offsetMin = 0;
    else {
      const t = tz.replace(":", "");
      const sign = t[0] === "-" ? -1 : 1;
      offsetMin = sign * (parseInt(t.slice(1, 3), 10) * 60 + parseInt(t.slice(3, 5), 10));
    }
  }
  const ms = Date.UTC(y, mo - 1, d, h, mi, s) - offsetMin * 60000;
  // reject impossible dates such as 31-Feb
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1) return null;
  return ms;
}

/** Clock-time bucket exactly as in the original ingestion code (no calendar check). */
export function classifyTiming(ms: number | null): TimingBucket {
  if (ms === null || Number.isNaN(ms)) return "Unknown";
  const { seconds } = toIst(ms);
  if (seconds < MARKET_OPEN_SECONDS) return "Pre-market";
  if (seconds <= MARKET_CLOSE_SECONDS) return "During-market";
  return "Post-market";
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return new Date(date + "T00:00:00Z").getUTCDay(); // 0 = Sunday
}

/**
 * Trading calendar. By default: weekdays minus the NSE holiday list.
 * If `sessions` (dates that actually have prices, e.g. NIFTY 50 history) is
 * supplied, those dates are authoritative inside their covered range.
 */
export class TradingCalendar {
  private sessions: Set<string> | null;
  private first: string | null;
  private last: string | null;

  constructor(sessions?: string[]) {
    if (sessions && sessions.length) {
      const sorted = [...sessions].sort();
      this.sessions = new Set(sorted);
      this.first = sorted[0];
      this.last = sorted[sorted.length - 1];
    } else {
      this.sessions = null;
      this.first = this.last = null;
    }
  }

  isTradingDay(date: string): boolean {
    if (this.sessions && this.first && this.last && date >= this.first && date <= this.last) {
      return this.sessions.has(date);
    }
    const wd = weekday(date);
    return wd !== 0 && wd !== 6 && !(date in NSE_HOLIDAYS);
  }

  nonTradingReason(date: string): string | null {
    if (this.isTradingDay(date)) return null;
    const wd = weekday(date);
    if (wd === 0) return "Sunday";
    if (wd === 6) return "Saturday";
    return NSE_HOLIDAYS[date] ? `Exchange holiday: ${NSE_HOLIDAYS[date]}` : "No exchange session";
  }

  nextTradingDay(date: string, inclusive = false): string {
    let d = inclusive ? date : addDays(date, 1);
    for (let i = 0; i < 30 && !this.isTradingDay(d); i++) d = addDays(d, 1);
    return d;
  }
}

export interface SessionMapping {
  bucket: TimingBucket; // clock-only rule (original code)
  sessionState: SessionState; // calendar-aware
  eventDateIst: string | null;
  reactionSession: string | null; // first session whose price can reflect the news
  mappingRule: string;
  boundaryReview: boolean; // within 5 minutes of 09:15 or 15:30
}

/** Report 7.3: map an event timestamp to its first reaction session. */
export function mapSession(ms: number | null, cal: TradingCalendar = new TradingCalendar()): SessionMapping {
  const bucket = classifyTiming(ms);
  if (ms === null) {
    return { bucket, sessionState: "Unknown", eventDateIst: null, reactionSession: null, mappingRule: "Timestamp missing or invalid - excluded", boundaryReview: false };
  }
  const { date, seconds } = toIst(ms);
  const boundaryReview =
    Math.abs(seconds - MARKET_OPEN_SECONDS) <= 300 || Math.abs(seconds - MARKET_CLOSE_SECONDS) <= 300;

  if (!cal.isTradingDay(date)) {
    const next = cal.nextTradingDay(date);
    return {
      bucket, sessionState: "Non-trading day", eventDateIst: date, reactionSession: next,
      mappingRule: `${cal.nonTradingReason(date)} - mapped to next eligible session ${next}`, boundaryReview,
    };
  }
  if (bucket === "Post-market") {
    const next = cal.nextTradingDay(date);
    return { bucket, sessionState: bucket, eventDateIst: date, reactionSession: next, mappingRule: `After 15:30 close - first reaction session ${next}`, boundaryReview };
  }
  return {
    bucket, sessionState: bucket, eventDateIst: date, reactionSession: date,
    mappingRule: bucket === "Pre-market" ? "Before 09:15 open - reacts in same-day session" : "Inside regular session - same-day session (daily data is a coarse proxy)",
    boundaryReview,
  };
}

export function formatIst(ms: number | null): string {
  if (ms === null) return "-";
  const p = toIst(ms);
  return p.iso.replace("T", " ").replace("+05:30", " IST");
}
