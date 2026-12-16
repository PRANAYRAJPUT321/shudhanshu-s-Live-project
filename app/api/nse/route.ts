/**
 * Live NSE corporate announcements (equities) for a date range.
 * Uses NSE's public website JSON endpoint (the same one the announcements page uses).
 * NSE requires a browser-like session cookie and may block some cloud IP ranges;
 * failures are reported to the UI rather than hidden. Review the NSE Data Sharing &
 * Usage Policy before using this beyond a local academic prototype.
 */
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BASE = "https://www.nseindia.com";

function ddmmyyyy(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
}

function collectCookies(res: Response): string {
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] };
  const list = anyHeaders.getSetCookie?.() ?? (res.headers.get("set-cookie") ?? "").split(/,(?=[^;]+?=)/);
  return list.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" }); } finally { clearTimeout(t); }
}

interface NseItem {
  symbol?: string; sm_name?: string; desc?: string; attchmntText?: string; an_dt?: string; sort_date?: string;
  attchmntFile?: string; seq_id?: string | number; sm_isin?: string; smIndustry?: string;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = url.searchParams.get("to") ?? new Date().toISOString().slice(0, 10);
  const from = url.searchParams.get("from") ?? to;
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 500);
  const symbol = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return NextResponse.json({ ok: false, error: "from/to must be YYYY-MM-DD" }, { status: 400 });
  }

  const headers: Record<string, string> = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };
  try {
    const warm = await fetchWithTimeout(`${BASE}/companies-listing/corporate-filings-announcements`, { headers });
    const cookie = collectCookies(warm);
    const api =
      `${BASE}/api/corporate-announcements?index=equities&from_date=${ddmmyyyy(from)}&to_date=${ddmmyyyy(to)}` +
      (symbol ? `&symbol=${encodeURIComponent(symbol)}` : "");
    const res = await fetchWithTimeout(api, {
      headers: { ...headers, Accept: "application/json, text/plain, */*", Referer: `${BASE}/companies-listing/corporate-filings-announcements`, Cookie: cookie },
    });
    if (!res.ok) throw new Error(`NSE responded HTTP ${res.status}`);
    const text = await res.text();
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new Error("NSE returned a non-JSON response (likely bot protection)"); }
    const items: NseItem[] = Array.isArray(data) ? data : ((data as { data?: NseItem[] })?.data ?? []);
    const total = items.length;
    const rows = items
      .filter((i) => i.symbol && (i.sort_date || i.an_dt))
      .slice(0, limit)
      .map((i) => ({
        announcement_id: i.seq_id ? `NSE-${i.seq_id}` : "",
        symbol: i.symbol,
        company_name: i.sm_name ?? i.symbol,
        announcement_time: i.sort_date ?? i.an_dt,
        subject: i.desc ?? "",
        details: i.attchmntText ?? "",
        source_url: i.attchmntFile || `${BASE}/companies-listing/corporate-filings-announcements?symbol=${i.symbol}`,
        attachment_url: i.attchmntFile ?? "",
        source_exchange: "NSE",
        industry: i.smIndustry ?? "",
      }));
    return NextResponse.json(
      { ok: true, from, to, total, returned: rows.length, retrievedAt: new Date().toISOString(), source: "nseindia.com corporate-announcements (equities)", rows },
      { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "AbortError" ? "NSE request timed out" : e.message) : String(e);
    return NextResponse.json({ ok: false, error: msg, hint: "NSE sometimes blocks cloud servers. Retry, switch to Demo walkthrough, or import a CSV on the Ingestion page." }, { status: 502 });
  }
}
