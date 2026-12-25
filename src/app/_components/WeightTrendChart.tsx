"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { WeightMeasurement } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";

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

// Drawn at the container's real width, so one unit is one CSS pixel and the
// axis labels keep their size on a phone instead of shrinking with the SVG.
const H = 210;
const PAD_BASE = { top: 16, bottom: 28, left: 40 };

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

export function WeightTrendChart({ measurements, targetWeightKg, targetBodyFatPercent, forecastWeight, forecastFat, daysWindow, hideTarget }: Props) {
  const { t, number, day } = useI18n();
  const [hover, setHover] = useState<Point | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const W = Math.max(260, width);
  const anyFat = measurements.some((m) => typeof m.bodyFatPercent === "number") || Boolean(forecastFat && forecastFat.length > 0);
  const PAD = { ...PAD_BASE, right: anyFat ? 40 : 12 };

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

    const tickCount = W < 400 ? 4 : 5;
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
    // PAD and W are derived from width and anyFat, both listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measurements, targetWeightKg, targetBodyFatPercent, forecastWeight, forecastFat, daysWindow, hideTarget, W, anyFat]);

  if (points.length < 2) {
    return (
      <div ref={containerRef} className="flex h-[180px] items-center justify-center rounded-[var(--radius-lg)] bg-surface-raised px-6 text-center text-[13px] text-text-tertiary">
        {t("chart.empty")}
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

  /** The measurement closest to the pointer, so a tap anywhere on the plot reads a value. */
  function nearestPoint(event: React.PointerEvent<SVGSVGElement>): Point | null {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return null;
    const x = ((event.clientX - box.left) / box.width) * W;
    let best: Point | null = null;
    for (const point of points) {
      if (!best || Math.abs(point.x - x) < Math.abs(best.x - x)) best = point;
    }
    return best;
  }

  return (
    <div ref={containerRef} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={t("chart.label")}
        className="block w-full touch-pan-y select-none"
        onPointerLeave={(event) => { if (event.pointerType === "mouse") setHover(null); }}
        onPointerDown={(event) => setHover(nearestPoint(event))}
        onPointerMove={(event) => { if (event.pointerType === "mouse" || event.buttons > 0) setHover(nearestPoint(event)); }}
      >
        {gridValues.map((v) => {
          const y = PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
          return (
            <g key={`w-${v}`}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="2 4" />
              <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize="11" fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
                {number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              </text>
            </g>
          );
        })}

        {hasFat &&
          fatGridValues.map((v) => {
            const y = PAD.top + (1 - (v - fatMin) / (fatMax - fatMin)) * (H - PAD.top - PAD.bottom);
            return (
              <g key={`f-${v}`}>
                <text x={W - PAD.right + 6} y={y + 3} textAnchor="start" fontSize="11" fill="var(--warning)" fontFamily="var(--font-mono)">
                  {number(v / 100, { style: "percent", maximumFractionDigits: 0 })}
                </text>
              </g>
            );
          })}

        {xTicks.map((tick, i) => (
          <g key={`x-${i}`}>
            <line x1={tick.x} x2={tick.x} y1={H - PAD.bottom} y2={H - PAD.bottom + 4} stroke="var(--border)" strokeWidth="1" />
            <text x={tick.x} y={H - PAD.bottom + 17} textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"} fontSize="11" fill="var(--text-tertiary)">
              {day(tick.date, { day: "numeric", month: "short" })}
            </text>
          </g>
        ))}

        {targetY !== null && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={targetY} y2={targetY} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="6 4" opacity="0.7" />
            <text x={PAD.left} y={targetY + 12} textAnchor="start" fontSize="10" fill="var(--accent)" fontFamily="var(--font-mono)">
              {t("chart.target", { value: `${targetWeightKg} kg` })}
            </text>
          </g>
        )}

        {fatTargetY !== null && hasFat && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={fatTargetY} y2={fatTargetY} stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="6 4" opacity="0.85" />
            <text x={W - PAD.right} y={fatTargetY - 5} textAnchor="end" fontSize="10" fill="var(--warning)" fontFamily="var(--font-mono)">
              {t("chart.target", { value: number((targetBodyFatPercent ?? 0) / 100, { style: "percent" }) })}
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

      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute rounded-[var(--radius-md)] border border-border-strong bg-surface-raised px-3 py-2 text-[13px] shadow-md"
          style={{
            left: `${(hover.x / W) * 100}%`,
            top: 0,
            transform: hover.x > W / 2 ? "translateX(-105%)" : "translateX(5%)",
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-text-primary">{number(hover.weightKg)} kg</span>
            {hoverFat !== undefined && <span className="font-mono font-semibold text-warning">{t("chart.fatShort", { value: number(hoverFat / 100, { style: "percent", maximumFractionDigits: 1 }) })}</span>}
          </div>
          <span className="text-text-tertiary">{day(hover.date, { weekday: "short", day: "numeric", month: "short" })}</span>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-text-tertiary">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded bg-accent" /> {t("chart.weight")}
        </span>
        {hasFat && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-warning" /> {t("chart.bodyFat")}
          </span>
        )}
        {forecastWeightPoints.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border border-dashed" style={{ borderColor: "var(--accent)" }} /> {t("chart.forecast")}
          </span>
        )}
        {forecastFatPoints.length > 0 && hasFat && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border border-dashed" style={{ borderColor: "var(--warning)" }} /> {t("chart.fatForecast")}
          </span>
        )}
      </div>
    </div>
  );
}
