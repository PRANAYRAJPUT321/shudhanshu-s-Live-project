/**
 * Daily OHLCV from Yahoo Finance chart API for NSE symbols (SYMBOL.NS) and NIFTY 50 (^NSEI).
 * Prices are Yahoo's split-adjusted daily bars; the in-progress session is dropped so an
 * intraday print is never treated as a close.
 */
import { NextResponse } from "next/server";
import { toIst } from "@/lib/calendar";
import type { Bar, PriceSeries } from "@/lib/eventStudy";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

function yahooTicker(sym: string) {
  if (sym.startsWith("^") || sym.includes(".")) return sym;
  return `${sym}.NS`;
}

async function fetchSeries(symbol: string, p1: number, p2: number): Promise<PriceSeries> {
  const ticker = yahooTicker(symbol);
  let lastErr = "";
  for (const host of ["query1", "query2"]) {
    try {
      const u = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${p1}&period2=${p2}&interval=1d&events=div%2Csplit&includePrePost=false`;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetch(u, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal, next: { revalidate: 900 } }).finally(() => clearTimeout(t));
      if (!res.ok) { lastErr = `Yahoo HTTP ${res.status} for ${ticker}`; continue; }
      const j = await res.json();
      const r = j?.chart?.result?.[0];
      if (!r) { lastErr = j?.chart?.error?.description ?? `No Yahoo data for ${ticker}`; continue; }
      const ts: number[] = r.timestamp ?? [];
      const q = r.indicators?.quote?.[0] ?? {};
      const now = toIst(Date.now());
      const bars: Bar[] = ts.map((s, i) => ({
        date: toIst(s * 1000).date,
        open: q.open?.[i] ?? null, high: q.high?.[i] ?? null, low: q.low?.[i] ?? null,
        close: q.close?.[i] ?? null, volume: q.volume?.[i] ?? null,
      }))
        .filter((b) => b.close !== null)
        // drop today's bar until the session has closed (16:00 IST buffer)
        .filter((b) => !(b.date === now.date && now.seconds < 16 * 3600));
      // de-duplicate dates (keep last)
      const byDate = new Map(bars.map((b) => [b.date, b]));
      return { symbol, currency: r.meta?.currency, bars: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), source: `Yahoo Finance chart (${ticker})` };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  return { symbol, bars: [], source: `Yahoo Finance chart (${ticker})`, error: lastErr || "Unavailable" };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbols = [...new Set((url.searchParams.get("symbols") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^[\^A-Z0-9&.\-_]{1,25}$/.test(s)))].slice(0, 80);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!symbols.length || !from || !to) return NextResponse.json({ ok: false, error: "symbols, from, to required" }, { status: 400 });
  const p1 = Math.floor(Date.parse(from + "T00:00:00Z") / 1000);
  const p2 = Math.floor(Date.parse(to + "T23:59:59Z") / 1000) + 86400;

  const out: Record<string, PriceSeries> = {};
  const queue = [...symbols];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const s = queue.shift()!;
      out[s] = await fetchSeries(s, p1, p2);
    }
  }));
  return NextResponse.json({ ok: true, retrievedAt: new Date().toISOString(), series: out }, { headers: { "Cache-Control": "s-maxage=600, stale-while-revalidate=1800" } });
}
