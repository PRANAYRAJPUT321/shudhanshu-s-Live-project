"use client";
import { useState } from "react";
import type { PriceSeries } from "@/lib/eventStudy";
import { fmtDate, inr } from "@/lib/format";

/** Stock close vs NIFTY 50 (rebased to the stock's baseline close), ±N sessions around the event. */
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

  const W = 760, H = 280, padL = 64, padR = 16, padT = 16, padB = 34;
  const vals = [...win.map((b) => b.close as number), ...benchLine.filter((v): v is number => v !== null)];
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || hi * 0.01 || 1;
  const x = (i: number) => padL + (i * (W - padL - padR)) / (win.length - 1);
  const y = (v: number) => padT + (1 - (v - (lo - span * 0.08)) / (span * 1.16)) * (H - padT - padB);
  const path = (arr: (number | null)[]) =>
    arr.map((v, i) => (v === null ? "" : `${i === 0 || arr[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(" ");
  const ri = win.findIndex((b) => b.date === bars[r].date);
  const ticks = 4;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${stock.symbol} closing price around the announcement`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          const i = Math.round(((px - padL) / (W - padL - padR)) * (win.length - 1));
          setHover(i >= 0 && i < win.length ? i : null);
        }}>
        {Array.from({ length: ticks + 1 }, (_, t) => {
          const v = lo - span * 0.08 + (span * 1.16 * t) / ticks;
          return (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} className="grid" />
              <text x={padL - 8} y={y(v) + 4} textAnchor="end" className="axis">{v.toFixed(v > 1000 ? 0 : 1)}</text>
            </g>
          );
        })}
        {ri >= 0 && (
          <>
            <rect x={x(ri) - 6} y={padT} width={12} height={H - padT - padB} className="event-band" />
            <text x={x(ri) + (ri > win.length * 0.8 ? -10 : 10)} y={padT + 10} textAnchor={ri > win.length * 0.8 ? "end" : "start"} className="axis strong">Reaction session</text>
          </>
        )}
        <path d={path(benchLine)} className="line bench" />
        <path d={path(win.map((b) => b.close))} className="line stock" />
        {[0, Math.floor(win.length / 2), win.length - 1].map((i) => (
          <text key={i} x={x(i)} y={H - 10} textAnchor={i === 0 ? "start" : i === win.length - 1 ? "end" : "middle"} className="axis">{fmtDate(win[i].date)}</text>
        ))}
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} className="crosshair" />
            <circle cx={x(hover)} cy={y(win[hover].close as number)} r={4} className="dot" />
          </>
        )}
      </svg>
      <div className="legend">
        <span><i className="sw stock" /> {stock.symbol} close</span>
        {bench && <span><i className="sw bench" /> NIFTY 50 (rebased to baseline close)</span>}
        {hover !== null && (
          <span className="hover-readout">{fmtDate(win[hover].date)} · close {inr(win[hover].close)}{benchLine[hover] ? ` · NIFTY-rebased ${inr(benchLine[hover])}` : ""}</span>
        )}
      </div>
    </div>
  );
}
