"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TradingCalendar, addDays, mapSession, toIst } from "@/lib/calendar";
import { normaliseFilings, type Filing } from "@/lib/ingestion";
import { arPath, computeStudy, type ArPoint, type PriceSeries, type StudyResult } from "@/lib/eventStudy";
import { buildDemo } from "@/lib/demo";
import { loadStore } from "@/lib/store";
import { compositeBenchmark, sessionDates } from "@/lib/benchmark";

export type Source = "live" | "imported" | "demo";
export type Preset = "1W" | "2W" | "1M" | "3M" | "custom";
export type Mode = "balanced" | "spread" | "latest";
export type Scope = "material" | "all";

export const PRESET_DAYS: Record<Exclude<Preset, "custom">, number> = { "1W": 6, "2W": 13, "1M": 29, "3M": 89 };
export const PRESET_LABEL: Record<Preset, string> = { "1W": "Last 1 week", "2W": "Last 2 weeks", "1M": "Last 1 month", "3M": "Last 3 months", custom: "Custom range" };

export interface EventRow {
  filing: Filing;
  sessionState: Filing["session_state"];
  reactionSession: string | null;
  mappingRule: string;
  confounded: number; // other filings of the same symbol mapped to the same reaction session
  study: StudyResult;
  path: ArPoint[];
}

export interface Options { source: Source; preset: Preset; from: string; to: string; limit: number; mode: Mode; scope: Scope; category: string; q: string }
export interface LiveMeta { total: number; inScope: number; matched: number; returned: number; categories: { name: string; count: number }[] }

interface Ctx {
  opts: Options;
  setOpts: (patch: Partial<Options>) => void;
  applied: Options | null;
  dirty: boolean;
  load: () => void;
  loading: string | null;
  progress: number | null; // 0..1
  error: string | null;
  notice: string | null;
  rows: EventRow[];
  prices: Record<string, PriceSeries>;
  bench?: PriceSeries;
  retrievedAt: string | null;
  liveMeta: LiveMeta | null;
}

const DataCtx = createContext<Ctx | null>(null);
export const useData = () => {
  const c = useContext(DataCtx);
  if (!c) throw new Error("useData outside provider");
  return c;
};

export const todayIst = () => toIst(Date.now()).date;
export function presetRange(p: Preset, from: string, to: string) {
  if (p === "custom") return { from, to };
  const t = todayIst();
  return { from: addDays(t, -PRESET_DAYS[p]), to: t };
}

const OPTS_KEY = "filinglens.opts.v3";
const defaultOpts = (): Options => {
  const r = presetRange("1M", "", "");
  return { source: "live", preset: "1M", from: r.from, to: r.to, limit: 100, mode: "balanced", scope: "material", category: "", q: "" };
};
const sameOpts = (a: Options, b: Options) => (Object.keys(a) as (keyof Options)[]).every((k) => a[k] === b[k]);

export function DataProvider({ children }: { children: ReactNode }) {
  const [opts, setOptsState] = useState<Options>(defaultOpts);
  const [applied, setApplied] = useState<Options | null>(null);
  const [filings, setFilings] = useState<Filing[]>([]);
  const [prices, setPrices] = useState<Record<string, PriceSeries>>({});
  const [bench, setBench] = useState<PriceSeries | undefined>();
  const [loading, setLoading] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retrievedAt, setRetrievedAt] = useState<string | null>(null);
  const [liveMeta, setLiveMeta] = useState<LiveMeta | null>(null);
  const [request, setRequest] = useState<Options | null>(null);
  const priceCache = useRef(new Map<string, PriceSeries>());
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // restore saved options once, then load
  useEffect(() => {
    let o = defaultOpts();
    try {
      const saved = JSON.parse(localStorage.getItem(OPTS_KEY) ?? "null");
      if (saved && typeof saved === "object") o = { ...o, ...saved };
    } catch { /* ignore */ }
    const r = presetRange(o.preset, o.from, o.to);
    o = { ...o, ...r };
    setOptsState(o);
    setRequest(o);
  }, []);

  const setOpts = useCallback((patch: Partial<Options>) => {
    const prev = optsRef.current;
    let next = { ...prev, ...patch };
    if (patch.preset && patch.preset !== "custom") next = { ...next, ...presetRange(patch.preset, next.from, next.to) };
    if ((patch.from || patch.to) && !patch.preset) next.preset = "custom";
    // the category list depends on the period and scope, so reset it when those change
    if (patch.from || patch.to || patch.preset || patch.scope) next.category = patch.category ?? "";
    optsRef.current = next;
    setOptsState(next);
    localStorage.setItem(OPTS_KEY, JSON.stringify(next));
    // a data-source switch loads immediately; other changes wait for "Apply"
    if (patch.source && patch.source !== prev.source) setRequest(next);
  }, []);

  const load = useCallback(() => setRequest({ ...optsRef.current }), []);

  useEffect(() => {
    if (!request) return;
    const o = request;
    let cancelled = false;
    (async () => {
      setError(null); setNotice(null); setProgress(null);
      try {
        if (o.source === "demo") {
          setLoading("Building synthetic demo dataset…");
          const d = buildDemo();
          if (cancelled) return;
          const inRange = d.filings.filter((f) => f.announcement_time_ist!.slice(0, 10) >= o.from && f.announcement_time_ist!.slice(0, 10) <= o.to);
          setFilings(inRange); setPrices(d.prices); setBench(d.bench); setLiveMeta(null);
          setRetrievedAt(new Date().toISOString());
          setNotice("Demo walkthrough: fictional companies and simulated prices. Do not use for research.");
          setApplied(o);
          return;
        }
        let fl: Filing[];
        if (o.source === "imported") {
          const all = Object.values(loadStore()).filter((f) => f.announcement_time_ist);
          const inRange = (f: Filing) => f.announcement_time_ist!.slice(0, 10) >= o.from && f.announcement_time_ist!.slice(0, 10) <= o.to;
          fl = (o.preset === "custom" ? all.filter(inRange) : all).sort((a, b) => (b.announcement_ms ?? 0) - (a.announcement_ms ?? 0));
          setLiveMeta(null);
          setNotice(fl.length
            ? `My dataset: ${fl.length} saved filing(s)${o.preset === "custom" ? " in the custom range" : " (all dates; choose a custom range to narrow)"}.`
            : "Your dataset is empty. Import a CSV on the Ingestion page, or save live NSE filings from the dashboard.");
        } else {
          setLoading(`Fetching NSE announcements ${o.from} → ${o.to}…`);
          const params = new URLSearchParams({ from: o.from, to: o.to, limit: String(o.limit), mode: o.mode, scope: o.scope });
          if (o.category) params.set("category", o.category);
          if (o.q) params.set("q", o.q);
          const res = await fetch(`/api/nse?${params}`);
          const j = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
          if (!j.ok) throw new Error(`${j.error}${j.hint ? ". " + j.hint : ""}`);
          fl = normaliseFilings(j.rows, "live-nse").rows.filter((f) => f.is_valid);
          setLiveMeta({ total: j.total, inScope: j.inScope, matched: j.matched, returned: j.returned, categories: j.categories ?? [] });
          setNotice(`Live NSE: ${j.total.toLocaleString("en-IN")} filings published ${o.from} → ${o.to}; ${j.matched.toLocaleString("en-IN")} match your filters; analysing ${fl.length} (${o.mode === "balanced" ? "balanced across timing groups, spread over the period" : o.mode === "spread" ? "spread evenly across the period" : "latest first"}).`);
        }
        if (cancelled) return;

        const syms = [...new Set(fl.map((f) => f.symbol))];
        const minDate = fl.reduce((m, f) => (f.announcement_time_ist && f.announcement_time_ist.slice(0, 10) < m ? f.announcement_time_ist.slice(0, 10) : m), o.from);
        const pFrom = addDays(minDate, -230), pTo = addDays(todayIst(), 1);
        const want = ["^NSEI", "NIFTYBEES", ...syms];
        const key = (s: string) => `${s}|${pFrom}|${pTo}`;
        const missing = want.filter((s) => !priceCache.current.has(key(s)));
        const CHUNK = 30;
        for (let i = 0; i < missing.length; i += CHUNK) {
          if (cancelled) return;
          setProgress(missing.length ? i / missing.length : 1);
          setLoading(`Loading Yahoo Finance prices… ${Math.min(i + CHUNK, missing.length)} of ${missing.length} symbols`);
          const chunk = missing.slice(i, i + CHUNK);
          const res = await fetch(`/api/prices?symbols=${encodeURIComponent(chunk.join(","))}&from=${pFrom}&to=${pTo}`);
          const j = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
          if (!j.ok) throw new Error(j.error ?? "Price request failed");
          for (const [s, series] of Object.entries(j.series as Record<string, PriceSeries>)) if (!series.error) priceCache.current.set(key(s), series);
          for (const s of chunk) if (!priceCache.current.has(key(s))) priceCache.current.set(key(s), (j.series[s] as PriceSeries) ?? { symbol: s, bars: [], source: "Yahoo Finance", error: "No data" });
        }
        if (cancelled) return;
        const p: Record<string, PriceSeries> = {};
        for (const s of syms) p[s] = priceCache.current.get(key(s))!;
        const b = compositeBenchmark(priceCache.current.get(key("^NSEI")), priceCache.current.get(key("NIFTYBEES")));
        setFilings(fl);
        setPrices(p);
        setBench(b);
        setRetrievedAt(new Date().toISOString());
        setApplied(o);
        const failed = Object.values(p).filter((s) => s?.error).length;
        if (failed) setNotice((n) => `${n ? n + " " : ""}${failed} symbol(s) have no Yahoo Finance prices (often SME or recently listed stocks).`);
      } catch (e) {
        if (!cancelled) { setError(e instanceof Error ? e.message : String(e)); setApplied(o); }
      } finally {
        if (!cancelled) { setLoading(null); setProgress(null); }
      }
    })();
    return () => { cancelled = true; };
  }, [request]);

  const rows = useMemo<EventRow[]>(() => {
    const cal = new TradingCalendar(sessionDates([bench, ...Object.values(prices)]));
    const mapped = filings.map((f) => ({ f, m: mapSession(f.announcement_ms, cal) }));
    const key = (s: string, r: string | null) => `${s}|${r}`;
    const counts = new Map<string, number>();
    mapped.forEach(({ f, m }) => counts.set(key(f.symbol, m.reactionSession), (counts.get(key(f.symbol, m.reactionSession)) ?? 0) + 1));
    return mapped.map(({ f, m }) => ({
      filing: { ...f, session_state: m.sessionState, reaction_session: m.reactionSession, mapping_rule: m.mappingRule },
      sessionState: m.sessionState,
      reactionSession: m.reactionSession,
      mappingRule: m.mappingRule,
      confounded: (counts.get(key(f.symbol, m.reactionSession)) ?? 1) - 1,
      study: computeStudy(m.reactionSession, prices[f.symbol], bench),
      path: arPath(m.reactionSession, prices[f.symbol], bench),
    }));
  }, [filings, prices, bench]);

  const dirty = !!applied && !sameOpts(applied, opts);
  const value: Ctx = { opts, setOpts, applied, dirty, load, loading, progress, error, notice, rows, prices, bench, retrievedAt, liveMeta };
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}
