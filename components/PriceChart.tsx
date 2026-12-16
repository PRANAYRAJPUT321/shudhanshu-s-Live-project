"use client";
import { useState } from "react";
import type { PriceSeries } from "@/lib/eventStudy";
import { fmtDate, inr } from "@/lib/format";

/** Stock close vs NIFTY 50 (rebased to the stock's baseline close) with daily volume, ±N sessions around the event. */
export function PriceChart({ stock, bench, baselineDate, reactionDate, before = 20, after = 10 }: {
  stock: PriceSeries; bench?: PriceSeries; baselineDate?: string; reactionDate: string; before?: number; after?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const bars = stock.bars.filter((b) => b.close);
  let r = bars.findIndex((b) => b.date >= reactionDate);
  if (r === -1) r = bars.length - 1;
  const win = bars.slice(Math.max(0, r - before), r + after + 1);
  if (win.length < 2) return <p className="muted">Not enough price history to draw a chart.</p>;

  const bMap = new Map((bench?.bars ?? []).map((b) => [b.date, b.close]));
  const baseIdx = baselineDate ? win.findIndex((b) => b.date === baselineDate) : 0;
  const anchor = win[Math.max(0, baseIdx)];
  const bAnchor = bMap.get(anchor.date);
  const benchLine = win.map((b) => {
    const v = bMap.get(b.date);
    return v && bAnchor ? (anchor.close as number) * (v / bAnchor) : null;
  });

  const W = 760, H = 330, L = 64, R = 16, T = 18, B = 30;
  const priceBottom = H - B - 74, volTop = priceBottom + 14, volBottom = H - B;
  const vals = [...win.map((b) => b.close as number), ...benchLine.filter((v): v is number => v !== null)];
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || hi * 0.01 || 1;
  const yLo = lo - span * 0.08, ySpan = span * 1.16;
  const x = (i: number) => L + (i * (W - L - R)) / (win.length - 1);
  const y = (v: number) => T + (1 - (v - yLo) / ySpan) * (priceBottom - T);
  const path = (arr: (number | null)[]) =>
    arr.map((v, i) => (v === null ? "" : `${i === 0 || arr[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(" ");
  const ri = win.findIndex((b) => b.date === bars[r].date);
  const maxVol = Math.max(...win.map((b) => b.volume ?? 0));
  const bw = Math.max(3, ((W - L - R) / win.length) * 0.6);
  const area = `${path(win.map((b) => b.close))} L${x(win.length - 1)},${priceBottom} L${x(0)},${priceBottom} Z`;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${stock.symbol} closing price and volume around the announcement`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          const i = Math.round(((px - L) / (W - L - R)) * (win.length - 1));
          setHover(i >= 0 && i < win.length ? i : null);
        }}>
        <defs>
          <linearGradient id="pc-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: 5 }, (_, t) => {
          const v = yLo + (ySpan * t) / 4;
          return (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="axis">{v.toLocaleString("en-IN", { maximumFractionDigits: v > 1000 ? 0 : 1 })}</text>
            </g>
          );
        })}
        {ri >= 0 && (
          <>
            <rect x={x(ri) - 7} y={T} width={14} height={volBottom - T} className="event-band" />
            <text x={x(ri) + (ri > win.length * 0.75 ? -12 : 12)} y={T + 10} textAnchor={ri > win.length * 0.75 ? "end" : "start"} className="axis strong">Reaction session</text>
          </>
        )}
        {baseIdx >= 0 && <line x1={x(baseIdx)} x2={x(baseIdx)} y1={T} y2={priceBottom} className="baseline-line" />}
        <path d={area} fill="url(#pc-fill)" />
        <path d={path(benchLine)} className="line bench" />
        <path d={path(win.map((b) => b.close))} className="line stock" />
        {maxVol > 0 && (
          <>
            <text x={L - 8} y={volTop + 8} textAnchor="end" className="axis">Vol</text>
            {win.map((b, i) => b.volume ? (
              <rect key={b.date} x={x(i) - bw / 2} y={volBottom - ((b.volume / maxVol) * (volBottom - volTop))} width={bw} height={(b.volume / maxVol) * (volBottom - volTop)} className={i === ri ? "vol on" : "vol"} />
            ) : null)}
          </>
        )}
        {[0, Math.floor(win.length / 2), win.length - 1].map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === win.length - 1 ? "end" : "middle"} className="axis">{fmtDate(win[i].date)}</text>
        ))}
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={volBottom} className="crosshair" />
            <circle cx={x(hover)} cy={y(win[hover].close as number)} r={4.5} className="dot" />
          </>
        )}
      </svg>
      <div className="legend">
        <span><i className="sw stock" /> {stock.symbol} close</span>
        {bench && <span><i className="sw bench" /> NIFTY 50 (rebased to the baseline close)</span>}
        <span><i className="sw base" /> baseline close</span>
        {hover !== null && (
          <span className="hover-readout">
            {fmtDate(win[hover].date)} · close {inr(win[hover].close)}
            {benchLine[hover] ? ` · NIFTY-rebased ${inr(benchLine[hover])}` : ""}
            {win[hover].volume ? ` · vol ${win[hover].volume!.toLocaleString("en-IN")}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
