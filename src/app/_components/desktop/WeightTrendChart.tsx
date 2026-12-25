"use client";

import { useMemo, useState } from "react";
import type { WeightMeasurement } from "@/lib/storage";

interface Props {
  measurements: WeightMeasurement[];
  targetWeightKg?: number;
  targetBodyFatPercent?: number;
  forecastWeight?: Array<{ date: string; value: number }>;
  forecastFat?: Array<{ date: string; value: number }>;
  daysWindow?: number;
  hideTarget?: boolean;
}

interface Point {
  date: string;
  weightKg: number;
  bodyFatPercent?: number;
  x: number;
  y: number;
}

const W = 640;
const H = 220;
const PAD = { top: 16, right: 42, bottom: 36, left: 44 };

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

export function WeightTrendChart({ measurements, targetWeightKg, targetBodyFatPercent, forecastWeight, forecastFat, daysWindow, hideTarget }: Props) {
  const [hover, setHover] = useState<Point | null>(null);

  const {
    points,
    rawPath,
    min,
    max,
    targetY,
    fatPoints,
    fatRawPath,
    fatMin,
    fatMax,
    fatTargetY,
    hasFat,
    forecastWeightPoints,
    forecastFatPoints,
    xTicks,
  } = useMemo(() => {
    const sortedAll = [...measurements].sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
    let sorted = sortedAll;
    if (daysWindow !== undefined && sortedAll.length > 0) {
      const latestDate = dayNumber(sortedAll[sortedAll.length - 1].date);
      const cutoff = latestDate - daysWindow * 86400000;
      const filtered = sortedAll.filter((m) => dayNumber(m.date) >= cutoff);
      if (filtered.length >= 2) sorted = filtered;
      else if (filtered.length === 1 && (forecastWeight && forecastWeight.length > 0)) sorted = filtered;
    }
    const hasForecast = (forecastWeight && forecastWeight.length > 0) || (forecastFat && forecastFat.length > 0);
    if (sorted.length < 2 && !hasForecast) {
      return {
        points: [] as Point[],
        rawPath: "",
        min: 0,
        max: 0,
        targetY: null as number | null,
        fatPoints: [] as Array<{ date: string; bodyFatPercent: number; x: number; y: number }>,
        fatRawPath: "",
        fatMin: 0,
        fatMax: 0,
        fatTargetY: null as number | null,
        hasFat: false,
        forecastWeightPoints: [] as Array<{ x: number; y: number; date: string; value: number }>,
        forecastFatPoints: [] as Array<{ x: number; y: number; date: string; value: number }>,
        xTicks: [] as Array<{ x: number; date: string; dayOffset: number }>,
      };
    }
    const weights = sorted.map((m) => m.weightKg);
    const allValues = [...weights];
    if (!hideTarget && targetWeightKg !== undefined) allValues.push(targetWeightKg);
    if (forecastWeight) allValues.push(...forecastWeight.map((f) => f.value));
    const lo = allValues.length ? Math.min(...allValues) : 0;
    const hi = allValues.length ? Math.max(...allValues) : 1;
    const span = Math.max(hi - lo, 1);
    const min = lo - span * 0.1;
    const max = hi + span * 0.1;

    const allDates = [...sorted.map((m) => m.date), ...(forecastWeight?.map((f) => f.date) ?? []), ...(forecastFat?.map((f) => f.date) ?? [])].sort();
    const t0 = allDates.length ? dayNumber(allDates[0]) : dayNumber(sorted[0]?.date ?? new Date().toISOString().slice(0, 10));
    const t1 = allDates.length ? dayNumber(allDates[allDates.length - 1]) : dayNumber(sorted[sorted.length - 1].date);
    const tSpan = Math.max(t1 - t0, 1);

    const toX = (date: string) => PAD.left + ((dayNumber(date) - t0) / tSpan) * (W - PAD.left - PAD.right);
    const toY = (kg: number) => PAD.top + (1 - (kg - min) / (max - min)) * (H - PAD.top - PAD.bottom);

    const points: Point[] = sorted.map((m) => ({
      date: m.date,
      weightKg: m.weightKg,
      bodyFatPercent: m.bodyFatPercent,
      x: toX(m.date),
      y: toY(m.weightKg),
    }));

    const rawPath = points.length > 1 ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") : "";

    const targetY =
      !hideTarget && targetWeightKg !== undefined
        ? targetWeightKg >= min && targetWeightKg <= max
          ? toY(targetWeightKg)
          : toY(Math.min(Math.max(targetWeightKg, min), max))
        : null;

    const fatEntries = sorted.filter((m) => typeof m.bodyFatPercent === "number" && Number.isFinite(m.bodyFatPercent)) as Array<WeightMeasurement & { bodyFatPercent: number }>;
    const hasFat = fatEntries.length > 0 || (forecastFat && forecastFat.length > 0);
    let fatPoints: Array<{ date: string; bodyFatPercent: number; x: number; y: number }> = [];
    let fatRawPath = "";
    let fatMin = 0;
    let fatMax = 0;
    let fatTargetY: number | null = null;

    if (fatEntries.length > 0 || (forecastFat && forecastFat.length > 0)) {
      const fatValues = fatEntries.map((m) => m.bodyFatPercent);
      const fatAllValues = [...fatValues];
      if (!hideTarget && targetBodyFatPercent !== undefined) fatAllValues.push(targetBodyFatPercent);
      if (forecastFat) fatAllValues.push(...forecastFat.map((f) => f.value));
      if (fatAllValues.length) {
        const fLo = Math.min(...fatAllValues);
        const fHi = Math.max(...fatAllValues);
        const fSpan = Math.max(fHi - fLo, 1);
        fatMin = fLo - fSpan * 0.15;
        fatMax = fHi + fSpan * 0.15;
        const toYFat = (pct: number) => PAD.top + (1 - (pct - fatMin) / (fatMax - fatMin)) * (H - PAD.top - PAD.bottom);
        fatPoints = fatEntries.map((m) => ({
          date: m.date,
          bodyFatPercent: m.bodyFatPercent,
          x: toX(m.date),
          y: toYFat(m.bodyFatPercent),
        }));
        if (fatPoints.length > 1) {
          fatRawPath = fatPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
        }
        fatTargetY =
          !hideTarget && targetBodyFatPercent !== undefined
            ? targetBodyFatPercent >= fatMin && targetBodyFatPercent <= fatMax
              ? toYFat(targetBodyFatPercent)
              : toYFat(Math.min(Math.max(targetBodyFatPercent, fatMin), fatMax))
            : null;
      }
    }

    const forecastWeightPoints =
      forecastWeight?.map((f) => ({ x: toX(f.date), y: toY(f.value), date: f.date, value: f.value })) ?? [];
    const forecastFatPoints = (() => {
      if (!forecastFat || forecastFat.length === 0) return [] as Array<{ x: number; y: number; date: string; value: number }>;
      if (fatEntries.length === 0) return [];
      const fatValues = fatEntries.map((m) => m.bodyFatPercent);
      const fLo = Math.min(...[...fatValues, ...forecastFat.map((f) => f.value), ...(targetBodyFatPercent !== undefined && !hideTarget ? [targetBodyFatPercent] : [])]);
      const fHi = Math.max(...[...fatValues, ...forecastFat.map((f) => f.value), ...(targetBodyFatPercent !== undefined && !hideTarget ? [targetBodyFatPercent] : [])]);
      const fSpan = Math.max(fHi - fLo, 1);
      const fMin = fLo - fSpan * 0.15;
      const fMax = fHi + fSpan * 0.15;
      const toYFat = (pct: number) => PAD.top + (1 - (pct - fMin) / (fMax - fMin)) * (H - PAD.top - PAD.bottom);
      return forecastFat.map((f) => ({ x: toX(f.date), y: toYFat(f.value), date: f.date, value: f.value }));
    })();

    const tickCount = 5;
    const xTicks = (() => {
      const allDates = [...sorted.map((m) => m.date), ...(forecastWeight?.map((f) => f.date) ?? []), ...(forecastFat?.map((f) => f.date) ?? [])].sort();
      if (allDates.length === 0) return [] as Array<{ x: number; date: string; dayOffset: number }>;
      const t0Tick = dayNumber(allDates[0]);
      const t1Tick = dayNumber(allDates[allDates.length - 1]);
      return Array.from({ length: tickCount }, (_, i) => {
        const ratio = i / (tickCount - 1);
        const ms = t0Tick + (t1Tick - t0Tick) * ratio;
        const date = new Date(ms).toISOString().slice(0, 10);
        const dayOffset = Math.round((ms - t0Tick) / 86400000);
        return { x: PAD.left + ratio * (W - PAD.left - PAD.right), date, dayOffset };
      });
    })();

    return { points, rawPath, min, max, targetY, fatPoints, fatRawPath, fatMin, fatMax, fatTargetY, hasFat, forecastWeightPoints, forecastFatPoints, xTicks };
  }, [measurements, targetWeightKg, targetBodyFatPercent, forecastWeight, forecastFat, daysWindow, hideTarget]);

  if (points.length < 2) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-raised text-xs text-text-tertiary">
        Add at least two measurements to see the trend chart.
      </div>
    );
  }

  const gridLines = 4;
  const gridValues = Array.from(
    { length: gridLines + 1 },
    (_, i) => min + ((max - min) / gridLines) * i,
  );
  const fatGridValues = hasFat
    ? Array.from({ length: gridLines + 1 }, (_, i) => fatMin + ((fatMax - fatMin) / gridLines) * i)
    : [];
  const hoverFat = hover?.bodyFatPercent;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Weight trend chart"
        className="w-full"
        onMouseLeave={() => setHover(null)}
      >
        {gridValues.map((v) => {
          const y = PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
          return (
            <g key={`w-${v}`}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="2 4" />
              <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize="10" fill="var(--accent)" fontFamily="var(--font-mono)">
                {v.toFixed(1)}
              </text>
            </g>
          );
        })}

        {hasFat &&
          fatGridValues.map((v) => {
            const y = PAD.top + (1 - (v - fatMin) / (fatMax - fatMin)) * (H - PAD.top - PAD.bottom);
            return (
              <g key={`f-${v}`}>
                <text x={W - PAD.right + 6} y={y + 3} textAnchor="start" fontSize="10" fill="var(--warning)" fontFamily="var(--font-mono)">
                  {v.toFixed(1)}%
                </text>
              </g>
            );
          })}

        {xTicks.map((t, i) => (
          <g key={`x-${i}`}>
            <line x1={t.x} x2={t.x} y1={H - PAD.bottom} y2={H - PAD.bottom + 4} stroke="var(--border)" strokeWidth="1" />
            <text x={t.x} y={H - PAD.bottom + 14} textAnchor="middle" fontSize="8" fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
              {t.date.slice(5)}
            </text>
            <text x={t.x} y={H - PAD.bottom + 24} textAnchor="middle" fontSize="7" fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
              +{t.dayOffset}d
            </text>
          </g>
        ))}

        {targetY !== null && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={targetY} y2={targetY} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="6 4" opacity="0.7" />
            <text x={PAD.left} y={targetY + 12} textAnchor="start" fontSize="10" fill="var(--accent)" fontFamily="var(--font-mono)">
              target {targetWeightKg} kg
            </text>
          </g>
        )}

        {fatTargetY !== null && hasFat && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={fatTargetY} y2={fatTargetY} stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="6 4" opacity="0.85" />
            <text x={W - PAD.right} y={fatTargetY - 5} textAnchor="end" fontSize="10" fill="var(--warning)" fontFamily="var(--font-mono)">
              target {targetBodyFatPercent}%
            </text>
          </g>
        )}

        <path d={rawPath} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />
        {forecastWeightPoints.length > 1 && (
          <path
            d={forecastWeightPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            opacity="0.85"
          />
        )}
        {hasFat && <path d={fatRawPath} fill="none" stroke="var(--warning)" strokeWidth="2.5" strokeLinecap="round" />}
        {forecastFatPoints.length > 1 && (
          <path
            d={forecastFatPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
            fill="none"
            stroke="var(--warning)"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            opacity="0.85"
          />
        )}

        {points.map((p) => (
          <circle
            key={`w-${p.date}`}
            cx={p.x}
            cy={p.y}
            r={hover?.date === p.date ? 5 : 3}
            fill={hover?.date === p.date ? "var(--accent)" : "var(--surface)"}
            stroke="var(--accent)"
            strokeWidth="1.5"
            pointerEvents="none"
          />
        ))}

        {hasFat &&
          fatPoints.map((p) => (
            <circle
              key={`f-${p.date}`}
              cx={p.x}
              cy={p.y}
              r={hover?.date === p.date ? 4.5 : 3}
              fill={hover?.date === p.date ? "var(--warning)" : "var(--surface)"}
              stroke="var(--warning)"
              strokeWidth="1.5"
              pointerEvents="none"
            />
          ))}

        {forecastWeightPoints.map((p) => (
          <circle key={`fw-${p.date}`} cx={p.x} cy={p.y} r={2.5} fill="var(--accent)" opacity="0.9" pointerEvents="none" />
        ))}
        {forecastFatPoints.map((p) => (
          <circle key={`ff-${p.date}`} cx={p.x} cy={p.y} r={2.5} fill="var(--warning)" opacity="0.9" pointerEvents="none" />
        ))}

        {hover && (
          <g>
            <line x1={hover.x} x2={hover.x} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--accent)" strokeWidth="1" opacity="0.25" />
          </g>
        )}

        {points.map((p, i) => {
          const prevX = i > 0 ? points[i - 1].x : PAD.left;
          const nextX = i < points.length - 1 ? points[i + 1].x : W - PAD.right;
          const x0 = i === 0 ? PAD.left : (prevX + p.x) / 2;
          const x1 = i === points.length - 1 ? W - PAD.right : (p.x + nextX) / 2;
          return (
            <rect
              key={p.date}
              x={x0}
              y={PAD.top}
              width={Math.max(x1 - x0, 1)}
              height={H - PAD.top - PAD.bottom}
              fill="transparent"
              onMouseEnter={() => setHover(p)}
            />
          );
        })}
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 py-1.5 text-xs shadow-md"
          style={{
            left: `${(hover.x / W) * 100}%`,
            top: 0,
            transform: hover.x > W / 2 ? "translateX(-105%)" : "translateX(5%)",
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-text-primary">{hover.weightKg} kg</span>
            {hoverFat !== undefined && <span className="font-mono font-semibold text-warning">{hoverFat}% bf</span>}
          </div>
          <span className="text-text-tertiary">{hover.date}</span>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-text-tertiary">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded bg-accent" /> Weight
        </span>
        {hasFat && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-warning" /> Body fat
          </span>
        )}
        {forecastWeightPoints.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border border-dashed" style={{ borderColor: "var(--accent)" }} /> Forecast
          </span>
        )}
        {forecastFatPoints.length > 0 && hasFat && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border border-dashed" style={{ borderColor: "var(--warning)" }} /> Fat forecast
          </span>
        )}
      </div>
    </div>
  );
}
