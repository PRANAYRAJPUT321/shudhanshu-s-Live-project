"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { TradingCalendar, addDays, mapSession, toIst } from "@/lib/calendar";
import { normaliseFilings, type Filing } from "@/lib/ingestion";
import { computeStudy, type PriceSeries, type StudyResult } from "@/lib/eventStudy";
import { buildDemo } from "@/lib/demo";
import { loadStore } from "@/lib/store";

export type Source = "live" | "imported" | "demo";
export type Preset = "1D" | "1W" | "2W" | "1M" | "3M" | "custom";

export const PRESET_DAYS: Record<Exclude<Preset, "custom">, number> = { "1D": 0, "1W": 6, "2W": 13, "1M": 29, "3M": 89 };
export const PRESET_LABEL: Record<Preset, string> = { "1D": "Today", "1W": "1 Week", "2W": "2 Weeks", "1M": "1 Month", "3M": "3 Months", custom: "Custom range" };

export interface EventRow {
  filing: Filing;
  sessionState: Filing["session_state"];
  reactionSession: string | null;
  mappingRule: string;
  confounded: number; // other filings of same symbol mapped to same reaction session
  study: StudyResult;
}

interface Ctx {
  source: Source; setSource: (s: Source) => void;
  preset: Preset; setPreset: (p: Preset) => void;
  range: { from: string; to: string }; setRange: (r: { from: string; to: string }) => void;
  limit: number; setLimit: (n: number) => void;
  load: () => void;
  loading: string | null;
  error: string | null;
  notice: string | null;
  rows: EventRow[];
  prices: Record<string, PriceSeries>;
  bench?: PriceSeries;
  retrievedAt: string | null;
}

const DataCtx = createContext<Ctx | null>(null);
export const useData = () => {
  const c = useContext(DataCtx);
  if (!c) throw new Error("useData outside provider");
  return c;
};

const todayIst = () => toIst(Date.now()).date;
export const rangeFor = (p: Preset, custom: { from: string; to: string }) => {
  if (p === "custom") return custom;
  const to = todayIst();
  return { from: addDays(to, -PRESET_DAYS[p]), to };
};

async function fetchPrices(symbols: string[], from: string, to: string): Promise<Record<string, PriceSeries>> {
  const out: Record<string, PriceSeries> = {};
  for (let i = 0; i < symbols.length; i += 40) {
    const chunk = symbols.slice(i, i + 40);
    const res = await fetch(`/api/prices?symbols=${encodeURIComponent(chunk.join(","))}&from=${from}&to=${to}`);
    const j = await res.json();
    if (!j.ok) throw new Error(j.error ?? "Price request failed");
    Object.assign(out, j.series);
  }
  return out;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [source, setSourceState] = useState<Source>("demo");
  const [preset, setPreset] = useState<Preset>("1M");
  const [custom, setCustom] = useState(() => ({ from: addDays(todayIst(), -29), to: todayIst() }));
  const [limit, setLimit] = useState(50);
  const [filings, setFilings] = useState<Filing[]>([]);
  const [prices, setPrices] = useState<Record<string, PriceSeries>>({});
  const [bench, setBench] = useState<PriceSeries | undefined>();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retrievedAt, setRetrievedAt] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const range = rangeFor(preset, custom);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("filinglens.source") : null;
    if (saved === "live" || saved === "imported" || saved === "demo") setSourceState(saved);
    setNonce(1);
  }, []);

  const setSource = (s: Source) => { setSourceState(s); localStorage.setItem("filinglens.source", s); setNonce((n) => n + 1); };
  const load = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (nonce === 0) return;
    let cancelled = false;
    (async () => {
      setError(null); setNotice(null);
      try {
        if (source === "demo") {
          setLoading("Building synthetic demo dataset…");
          const d = buildDemo();
          if (cancelled) return;
          setFilings(d.filings.filter((f) => f.reaction_session && f.announcement_time_ist!.slice(0, 10) >= range.from && f.announcement_time_ist!.slice(0, 10) <= range.to));
          setPrices(d.prices); setBench(d.bench); setRetrievedAt(new Date().toISOString());
          setNotice("Demo walkthrough: fictional companies and simulated prices. Not for research use.");
          return;
        }
        let fl: Filing[];
        if (source === "imported") {
          const all = Object.values(loadStore()).filter((f) => f.announcement_time_ist);
          const inRange = (f: Filing) => f.announcement_time_ist!.slice(0, 10) >= range.from && f.announcement_time_ist!.slice(0, 10) <= range.to;
          // presets apply to live data; imported filings show in full unless a custom range is chosen
          fl = (preset === "custom" ? all.filter(inRange) : all).sort((a, b) => (b.announcement_ms ?? 0) - (a.announcement_ms ?? 0));
          setNotice(fl.length ? `Imported filings: ${fl.length} stored record(s)${preset === "custom" ? " in the custom range" : " (all dates)"}.` : "No imported filings yet. Upload a CSV on the Ingestion page.");
        } else {
          setLoading("Fetching live NSE announcements…");
          const res = await fetch(`/api/nse?from=${range.from}&to=${range.to}&limit=${limit}`);
          const j = await res.json();
          if (!j.ok) throw new Error(`${j.error}. ${j.hint ?? ""}`);
          fl = normaliseFilings(j.rows, "live-nse").rows.filter((f) => f.is_valid);
          setNotice(`Live NSE queue: showing ${fl.length} of ${j.total} filings published ${range.from} → ${range.to} (latest first).`);
        }
        if (cancelled) return;
        setFilings(fl);
        const syms = [...new Set(fl.map((f) => f.symbol))];
        const minDate = fl.reduce((m, f) => (f.announcement_time_ist && f.announcement_time_ist < m ? f.announcement_time_ist : m), range.from + "T");
        setLoading(`Loading Yahoo Finance prices for ${syms.length} symbols + NIFTY 50…`);
        const p = await fetchPrices(["^NSEI", ...syms], addDays(minDate.slice(0, 10), -230), addDays(todayIst(), 1));
        if (cancelled) return;
        const { ["^NSEI"]: b, ...rest } = p;
        setBench(b?.error ? undefined : b);
        setPrices(rest);
        setRetrievedAt(new Date().toISOString());
        const failed = Object.values(rest).filter((s) => s.error).length;
        if (failed) setNotice((n) => `${n ? n + " " : ""}${failed} symbol(s) had no Yahoo price data.`);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(null);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const rows = useMemo<EventRow[]>(() => {
    const cal = new TradingCalendar(bench?.bars.map((b) => b.date));
    const mapped = filings.map((f) => ({ f, m: mapSession(f.announcement_ms, cal) }));
    const key = (s: string, r: string | null) => `${s}|${r}`;
    const counts = new Map<string, number>();
    mapped.forEach(({ f, m }) => counts.set(key(f.symbol, m.reactionSession), (counts.get(key(f.symbol, m.reactionSession)) ?? 0) + 1));
    return mapped.map(({ f, m }) => ({
      filing: f,
      sessionState: m.sessionState,
      reactionSession: m.reactionSession,
      mappingRule: m.mappingRule,
      confounded: (counts.get(key(f.symbol, m.reactionSession)) ?? 1) - 1,
      study: computeStudy(m.reactionSession, prices[f.symbol], bench),
    }));
  }, [filings, prices, bench]);

  const value: Ctx = {
    source, setSource, preset, setPreset, range, setRange: (r) => { setCustom(r); setPreset("custom"); }, limit, setLimit,
    load, loading, error, notice, rows, prices, bench, retrievedAt,
  };
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}
