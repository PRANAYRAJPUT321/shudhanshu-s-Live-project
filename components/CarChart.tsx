"use client";
import { useState } from "react";

export interface Series { name: string; color: string; points: { x: number; y: number; n?: number }[]; dashed?: boolean }

/** Line chart over event time k (sessions relative to the reaction session), with a zero line and k = 0 marker. */
export function CarChart({ series, yLabel, height = 260, bars }: { series: Series[]; yLabel: string; height?: number; bars?: { x: number; y: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <p className="muted">Not enough post-event sessions yet to draw this chart.</p>;
  const xs = [...new Set(all.map((p) => p.x).concat(bars?.map((b) => b.x) ?? []))].sort((a, b) => a - b);
  const xMin = xs[0], xMax = xs[xs.length - 1];
  const ys = all.map((p) => p.y).concat(bars?.map((b) => b.y) ?? [], [0]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = (hi - lo) * 0.12 || 0.5;
  lo -= pad; hi += pad;
  const W = 760, H = height, L = 56, R = 16, T = 14, B = 34;
  const x = (v: number) => L + ((v - xMin) / (xMax - xMin || 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = niceTicks(lo, hi, 5);
  const bw = Math.max(4, ((W - L - R) / (xs.length || 1)) * 0.5);

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={yLabel}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const v = xMin + ((px - L) / (W - L - R)) * (xMax - xMin);
          const nearest = xs.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), xs[0]);
          setHover(nearest);
        }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === 0 ? "zero" : "grid"} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="axis">{t.toFixed(Math.abs(hi - lo) < 4 ? 1 : 0)}</text>
          </g>
        ))}
        {xMin <= 0 && xMax >= 0 && <rect x={x(0) - 6} y={T} width={12} height={H - T - B} className="event-band" />}
        {bars?.map((b) => (
          <rect key={b.x} x={x(b.x) - bw / 2} width={bw} y={Math.min(y(0), y(b.y))} height={Math.abs(y(b.y) - y(0))} className={b.y >= 0 ? "bar-pos" : "bar-neg"} />
        ))}
        {series.map((s) => (
          <g key={s.name}>
            <path d={s.points.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2.2} strokeDasharray={s.dashed ? "5 4" : undefined} />
            {s.points.map((p) => <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r={hover === p.x ? 4.5 : 2.5} fill={s.color} />)}
          </g>
        ))}
        {xs.filter((v) => Number.isInteger(v) && (xs.length < 18 || v % 2 === 0)).map((v) => (
          <text key={v} x={x(v)} y={H - 12} textAnchor="middle" className={`axis ${v === 0 ? "strong" : ""}`}>{v === 0 ? "0" : v > 0 ? `+${v}` : v}</text>
        ))}
        <text x={W - R} y={H - 1} textAnchor="end" className="axis">sessions relative to reaction session</text>
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="crosshair" />}
      </svg>
      <div className="legend">
        {series.map((s) => <span key={s.name}><i className="sw" style={{ background: s.color }} /> {s.name}</span>)}
        {bars && <span><i className="sw bar-pos-sw" /> daily AR</span>}
        {hover !== null && (
          <span className="hover-readout">
            k = {hover > 0 ? "+" : ""}{hover}:{" "}
            {series.map((s) => { const p = s.points.find((q) => q.x === hover); return p ? `${s.name} ${p.y >= 0 ? "+" : ""}${p.y.toFixed(2)}${p.n ? ` (n=${p.n})` : ""}` : null; }).filter(Boolean).join(" · ")}
            {bars?.find((b) => b.x === hover) ? ` · AR ${bars.find((b) => b.x === hover)!.y.toFixed(2)}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

function niceTicks(lo: number, hi: number, n: number): number[] {
  const span = hi - lo;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.abs(t) < 1e-9 ? 0 : +t.toFixed(6));
  return out;
}
