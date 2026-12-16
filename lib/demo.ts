/**
 * Demo walkthrough data. ALL VALUES ARE SYNTHETIC: fictional companies, fictional
 * filings and simulated prices. Never use for research (report 10.5 / 11.1).
 */
import { TradingCalendar, addDays, toIst } from "./calendar.ts";
import { normaliseFilings, type Filing } from "./ingestion.ts";
import type { Bar, PriceSeries } from "./eventStudy.ts";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r: () => number) {
  const u = Math.max(r(), 1e-12), v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const COMPANIES = [
  ["DEMOAUTO", "Demo Auto Components Ltd (synthetic)", 412],
  ["DEMOBANK", "Demo Bank of Bharat Ltd (synthetic)", 1180],
  ["DEMOCHEM", "Demo Speciality Chemicals Ltd (synthetic)", 1590],
  ["DEMOFIN", "Demo Capital Finance Ltd (synthetic)", 346],
  ["DEMOINFRA", "Demo Infra Projects Ltd (synthetic)", 222],
  ["DEMOIT", "Demo Software Systems Ltd (synthetic)", 588],
  ["DEMOPHARMA", "Demo Pharma Labs Ltd (synthetic)", 945],
  ["DEMOPOWER", "Demo Power Equipment Ltd (synthetic)", 818],
  ["DEMOREALTY", "Demo Realty Ltd (synthetic)", 1702],
  ["DEMOSTEEL", "Demo Steel & Pipes Ltd (synthetic)", 51],
  ["DEMOTELE", "Demo Telecom Services Ltd (synthetic)", 58],
  ["DEMOFMCG", "Demo Consumer Brands Ltd (synthetic)", 2140],
] as const;

const SUBJECTS: [string, string, number][] = [
  ["Financial Results", "Board approved unaudited financial results for the quarter.", 3.2],
  ["Outcome of Board Meeting", "Outcome of board meeting including dividend recommendation.", 2.2],
  ["Bagging/Receiving of orders/contracts", "Company has received a large domestic order.", 2.8],
  ["Analysts/Institutional Investor Meet/Con. Call Updates", "Schedule of analyst / institutional investor meet.", 0.6],
  ["Press Release", "Press release on business update.", 1.2],
  ["Resignation of Director/KMP/SMP", "Resignation of a key managerial personnel.", 1.6],
  ["Closure of Buy Back", "Buyback through open market route closed.", 1.4],
  ["Trading Window", "Closure of trading window for designated persons.", 0.3],
  ["Copy of Newspaper Publication", "Copy of newspaper publication.", 0.2],
  ["Credit Rating", "Credit rating reaffirmed / revised.", 1.5],
];

/** Build the synthetic dataset relative to `now` so the demo always looks current. */
export function buildDemo(now = Date.now()) {
  const r = rng(158);
  const today = toIst(now).date;
  const cal = new TradingCalendar();
  const sessions: string[] = [];
  for (let d = addDays(today, -420); d <= today; d = addDays(d, 1)) if (cal.isTradingDay(d)) sessions.push(d);
  // most recent session close is "available" only after 15:30 IST
  if (sessions[sessions.length - 1] === today && toIst(now).seconds < 15.5 * 3600) sessions.pop();

  // filings: ~30 over the last 35 days
  const rawFilings: Record<string, string>[] = [];
  for (let i = 0; i < 32; i++) {
    const [sym, name] = COMPANIES[Math.floor(r() * COMPANIES.length)];
    const [subject, details] = SUBJECTS[Math.floor(r() * SUBJECTS.length)];
    const day = addDays(today, -Math.floor(r() * 35));
    const bucket = r();
    const secs = bucket < 0.3 ? 7 * 3600 + Math.floor(r() * 7500) : bucket < 0.65 ? 9.3 * 3600 + Math.floor(r() * 21000) : 15.75 * 3600 + Math.floor(r() * 20000);
    const hh = String(Math.floor(secs / 3600)).padStart(2, "0"), mm = String(Math.floor((secs % 3600) / 60)).padStart(2, "0"), ss = String(Math.floor(secs % 60)).padStart(2, "0");
    rawFilings.push({
      symbol: sym, company_name: name, announcement_time: `${day} ${hh}:${mm}:${ss}`,
      subject, details: `${details} [SYNTHETIC DEMO RECORD]`, source_url: `https://example.com/demo-filing/${sym.toLowerCase()}-${i + 1}`,
      source_exchange: "DEMO",
    });
  }
  const filings: Filing[] = normaliseFilings(rawFilings, "demo", now).rows
    .filter((f) => f.announcement_ms! <= now)
    .sort((a, b) => (b.announcement_ms ?? 0) - (a.announcement_ms ?? 0));

  // shocks keyed by symbol|reaction session
  const shocks = new Map<string, number>();
  for (const f of filings) {
    const size = SUBJECTS.find((s) => s[0] === f.subject)?.[2] ?? 1;
    const timingMult = f.session_state === "Pre-market" ? 1.3 : f.session_state === "During-market" ? 0.8 : 1.0;
    const sign = r() < 0.55 ? 1 : -1;
    shocks.set(`${f.symbol}|${f.reaction_session}`, sign * size * timingMult * (0.6 + r()));
  }

  const marketRets = sessions.map(() => 0.03 + 0.9 * gauss(r));
  const mkSeries = (symbol: string, start: number, beta: number, vol: number, isBench = false): PriceSeries => {
    let p = start;
    const bars: Bar[] = sessions.map((date, i) => {
      const shock = isBench ? 0 : shocks.get(`${symbol}|${date}`) ?? 0;
      const ret = isBench ? marketRets[i] : beta * marketRets[i] + vol * gauss(r) + shock;
      const open = p * (1 + (isBench ? 0.2 * gauss(r) : shock * 0.7 + 0.3 * gauss(r)) / 100);
      p = p * (1 + ret / 100);
      const v = isBench ? null : Math.round(200000 * (1 + 0.3 * gauss(r) ** 2) * (shock ? 1 + Math.abs(shock) / 1.5 : 1));
      return { date, open: +open.toFixed(2), close: +p.toFixed(2), volume: v };
    });
    return { symbol, bars, source: "Synthetic demo series" };
  };
  const prices: Record<string, PriceSeries> = {};
  for (const [sym, , start] of COMPANIES) prices[sym] = mkSeries(sym, start, 0.7 + r() * 0.7, 1.1 + r(), false);
  const bench = mkSeries("^NSEI", 24000, 1, 0, true);
  return { filings, prices, bench };
}
