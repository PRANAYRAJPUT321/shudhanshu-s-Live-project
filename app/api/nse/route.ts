/**
 * Live NSE corporate announcements (equities) for a date range.
 *
 * Uses the public JSON endpoint behind the NSE announcements page. NSE needs a
 * browser-like session cookie and can block some cloud IP ranges; failures are
 * returned to the UI rather than hidden. Review the NSE Data Sharing & Usage
 * Policy before using this beyond an academic prototype.
 *
 * Query params:
 *   from, to   YYYY-MM-DD (IST calendar dates)
 *   limit      max filings returned (1-500)
 *   mode       "balanced" (equal share per timing group, each spread across days; default)
 *              | "spread" (evenly across the days in the period) | "latest"
 *   scope      "material" (drop routine/administrative filings, default) | "all"
 *   category   exact NSE subject (desc) to keep, optional
 *   q          keyword in symbol, company or subject, optional
 */
import { NextResponse } from "next/server";
import { isRoutineSubject, selectFilings } from "@/lib/nseSelect";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BASE = "https://www.nseindia.com";

interface NseItem {
  symbol?: string; sm_name?: string; desc?: string; attchmntText?: string; an_dt?: string; sort_date?: string;
  attchmntFile?: string; seq_id?: string | number; smIndustry?: string;
}

// Warm-instance cache (per serverless instance) - avoids re-downloading large ranges.
const cache = new Map<string, { at: number; items: NseItem[] }>();
const TTL_MS = 5 * 60 * 1000;

const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("-");

function collectCookies(res: Response): string {
  const h = res.headers as unknown as { getSetCookie?: () => string[] };
  const list = h.getSetCookie?.() ?? (res.headers.get("set-cookie") ?? "").split(/,(?=[^;]+?=)/);
  return list.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" }); } finally { clearTimeout(t); }
}

async function fetchNse(from: string, to: string): Promise<NseItem[]> {
  const key = `${from}|${to}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.items;

  const headers: Record<string, string> = { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" };
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // NSE may redirect between nseindia.com and nseindia.in. fetch drops cookies on a
      // cross-origin redirect, so follow redirects by hand and keep every cookie we receive.
      let base = BASE;
      const page = "/companies-listing/corporate-filings-announcements";
      const jar: string[] = [];
      let warm = await fetchWithTimeout(`${base}${page}`, { headers, redirect: "manual" }, 12000);
      for (let hop = 0; hop < 3 && warm.status >= 300 && warm.status < 400 && warm.headers.get("location"); hop++) {
        jar.push(collectCookies(warm));
        base = new URL(warm.headers.get("location")!, base).origin;
        warm = await fetchWithTimeout(`${base}${page}`, { headers, redirect: "manual" }, 12000);
      }
      jar.push(collectCookies(warm));
      const cookie = jar.filter(Boolean).join("; ");
      const res = await fetchWithTimeout(
        `${base}/api/corporate-announcements?index=equities&from_date=${ddmmyyyy(from)}&to_date=${ddmmyyyy(to)}`,
        { headers: { ...headers, Accept: "application/json, text/plain, */*", Referer: `${base}${page}`, Cookie: cookie } },
        40000,
      );
      if (!res.ok) throw new Error(`NSE responded HTTP ${res.status}`);
      const text = await res.text();
      let data: unknown;
      try { data = JSON.parse(text); } catch { throw new Error("NSE returned a non-JSON response (bot protection)"); }
      const items: NseItem[] = Array.isArray(data) ? data : ((data as { data?: NseItem[] })?.data ?? []);
      cache.set(key, { at: Date.now(), items });
      if (cache.size > 20) cache.delete(cache.keys().next().value!);
      return items;
    } catch (e) {
      lastErr = e instanceof Error ? (e.name === "AbortError" ? "NSE request timed out" : e.message) : String(e);
    }
  }
  throw new Error(lastErr);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = url.searchParams.get("to") ?? new Date().toISOString().slice(0, 10);
  const from = url.searchParams.get("from") ?? to;
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 500);
  const m = url.searchParams.get("mode");
  const mode = m === "latest" || m === "spread" ? m : "balanced";
  const scope = url.searchParams.get("scope") === "all" ? "all" : "material";
  const category = (url.searchParams.get("category") ?? "").trim();
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return NextResponse.json({ ok: false, error: "from/to must be YYYY-MM-DD with from <= to" }, { status: 400 });
  }
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 184) {
    return NextResponse.json({ ok: false, error: "Range too large: maximum 6 months per request" }, { status: 400 });
  }

  try {
    const items = (await fetchNse(from, to)).filter((i) => i.symbol && (i.sort_date || i.an_dt));
    const total = items.length;

    // facets over the whole period (before category / keyword filters)
    const scoped = scope === "material" ? items.filter((i) => !isRoutineSubject(i.desc ?? "")) : items;
    const counts = new Map<string, number>();
    for (const i of scoped) counts.set(i.desc ?? "", (counts.get(i.desc ?? "") ?? 0) + 1);
    const categories = [...counts.entries()].filter(([k]) => k).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([name, count]) => ({ name, count }));

    let pool = scoped;
    if (category) pool = pool.filter((i) => i.desc === category);
    if (q) pool = pool.filter((i) => `${i.symbol} ${i.sm_name} ${i.desc}`.toLowerCase().includes(q));
    const matched = pool.length;

    const picked = selectFilings(pool.map((i) => ({ ...i, _time: (i.sort_date ?? i.an_dt)! })), limit, mode);
    const url = (v?: string) => (v && /^https?:\/\//i.test(v.trim()) ? v.trim() : "");
    const rows = picked.map((i) => ({
      announcement_id: i.seq_id ? `NSE-${i.seq_id}` : "",
      symbol: i.symbol,
      company_name: i.sm_name ?? i.symbol,
      announcement_time: i._time,
      subject: i.desc ?? "",
      details: i.attchmntText ?? "",
      // NSE sends "-" when a filing has no attachment (e.g. exchange-initiated queries)
      source_url: url(i.attchmntFile) || `${BASE}/get-quotes/equity?symbol=${encodeURIComponent(i.symbol!)}`,
      attachment_url: url(i.attchmntFile),
      source_exchange: "NSE",
      industry: i.smIndustry ?? "",
    }));
    return NextResponse.json(
      { ok: true, from, to, total, inScope: scoped.length, matched, returned: rows.length, mode, scope, categories, retrievedAt: new Date().toISOString(), source: "nseindia.com corporate-announcements (equities)", rows },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" } },
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e), hint: "NSE sometimes blocks cloud servers or times out on very large ranges. Retry, shorten the period, switch to Demo walkthrough, or import a CSV on the Ingestion page." },
      { status: 502 },
    );
  }
}
