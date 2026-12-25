"use client";

import { useEffect, useMemo, useState } from "react";
import type { Profile } from "@/lib/storage";
import { clearForecastRevision, tdee, upsertProfile, useEntries, useMeasurements } from "@/lib/storage";
import { calculateAdaptivePlan, profileWithLatestMeasurement } from "@/lib/adaptive";
import { getLatestMeasurement } from "@/lib/tracking";
import { getWeeklyRateKg } from "@/lib/tracking";
import { generateForecastWithFixedBreaks, getNextBreakRemaining, getValidForecastRevision, type ForecastPoint, type BreakRange } from "@/lib/forecast";
import { Button, Card, ConfirmDialog } from "./ui";
import ReportExport from "./ReportExport";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

interface ForecastChartProps {
  title: string;
  unit: string;
  actual: Array<{ date: string; value: number }>;
  forecast: Array<{ date: string; value: number; dayOffset: number }>;
  breaks?: Array<{ startDate: string; endDate: string; startOffset: number; endOffset: number }>;
  target?: number;
  color: string;
}

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 36, left: 44 };

function ForecastChart({ title, unit, actual, forecast, breaks = [], target, color }: ForecastChartProps) {
  const [hover, setHover] = useState<{ x: number; date: string; value: number; isForecast: boolean } | null>(null);
  const hasData = actual.length >= 1;

  const { points, forecastPoints, min, max, targetY, xTicks, breakRects } = useMemo(() => {
    if (!hasData && forecast.length === 0) {
      return {
        points: [] as Array<{ x: number; y: number; date: string; value: number }>,
        forecastPoints: [] as Array<{ x: number; y: number; date: string; value: number }>,
        min: 0,
        max: 0,
        targetY: null as number | null,
        xTicks: [] as Array<{ x: number; date: string; dayOffset: number }>,
        breakRects: [] as Array<{ x: number; width: number }>,
      };
    }
    const allDates = [...actual.map((a) => a.date), ...forecast.map((f) => f.date)];
    const sortedDates = [...allDates].sort();
    const t0 = dayNumber(sortedDates[0]);
    const t1 = dayNumber(sortedDates[sortedDates.length - 1]);
    const tSpan = Math.max(t1 - t0, 1);
    const allValues = [...actual.map((a) => a.value), ...forecast.map((f) => f.value)];
    if (target !== undefined) allValues.push(target);
    const lo = Math.min(...allValues);
    const hi = Math.max(...allValues);
    const span = Math.max(hi - lo, 1);
    const min = lo - span * 0.12;
    const max = hi + span * 0.12;
    const toX = (date: string) => PAD.left + ((dayNumber(date) - t0) / tSpan) * (W - PAD.left - PAD.right);
    const toY = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
    const points = actual.map((a) => ({ x: toX(a.date), y: toY(a.value), date: a.date, value: a.value }));
    const forecastPoints = forecast.map((f) => ({ x: toX(f.date), y: toY(f.value), date: f.date, value: f.value }));
    const targetY = target !== undefined ? toY(Math.min(Math.max(target, min), max)) : null;
    const tickCount = 5;
    const xTicks = Array.from({ length: tickCount }, (_, i) => {
      const ratio = i / (tickCount - 1);
      const ms = t0 + (t1 - t0) * ratio;
      const date = new Date(ms).toISOString().slice(0, 10);
      const dayOffset = Math.round((ms - t0) / 86400000);
      return { x: PAD.left + ratio * (W - PAD.left - PAD.right), date, dayOffset };
    });
    const breakRects = breaks.map((b) => {
      const x1 = toX(b.startDate);
      const x2 = toX(b.endDate);
      return { x: Math.min(x1, x2), width: Math.abs(x2 - x1) };
    });
    return { points, forecastPoints, min, max, targetY, xTicks, breakRects };
  }, [actual, forecast, breaks, target, hasData]);

  if (!hasData && forecast.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-raised text-xs text-text-tertiary">
        Not enough data for forecast.
      </div>
    );
  }

  const gridLines = 4;
  const gridValues = Array.from({ length: gridLines + 1 }, (_, i) => min + ((max - min) / gridLines) * i);
  const forecastPath = forecastPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const actualPath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const chartDates = [...actual.map((point) => point.date), ...forecast.map((point) => point.date)].sort();
  const startDate = chartDates[0];
  const endDate = chartDates[chartDates.length - 1];
  const daysTotal = forecast.length > 0 ? forecast[forecast.length - 1].dayOffset : null;

  return (
    <div className="relative rounded-[var(--radius-md)] border border-border bg-surface p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        <span className="text-xs text-text-tertiary">
          {startDate && endDate ? `${startDate} to ${endDate} · ${daysTotal === null ? "No active forecast" : `+${daysTotal} days`}` : ""}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} forecast chart`} className="mt-3 w-full" onMouseLeave={() => setHover(null)}>
        {gridValues.map((v) => {
          const y = PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
          return (
            <g key={v}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" strokeDasharray="2 4" />
              <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize="10" fill={color} fontFamily="var(--font-mono)">
                {v.toFixed(1)}
              </text>
            </g>
          );
        })}
        {breakRects.map((r, i) => (
          <g key={`br-${i}`}>
            <rect x={r.x} y={PAD.top} width={Math.max(r.width, 10)} height={H - PAD.top - PAD.bottom} fill="var(--warning)" opacity="0.13" rx="3" />
            <rect x={r.x} y={PAD.top} width={Math.max(r.width, 10)} height={H - PAD.top - PAD.bottom} fill="none" stroke="var(--warning)" strokeWidth="1" opacity="0.18" rx="3" />
          </g>
        ))}
        {breakRects.length > 0 && (
          <text x={W - PAD.right} y={PAD.top + 10} textAnchor="end" fontSize="8" fill="var(--warning)" fontFamily="var(--font-mono)" opacity="0.95">
            maintenance break
          </text>
        )}
        {targetY !== null && target !== undefined && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={targetY} y2={targetY} stroke={color} strokeWidth="1.5" strokeDasharray="6 4" opacity="0.7" />
            <text x={PAD.left} y={targetY + 12} textAnchor="start" fontSize="10" fill={color} fontFamily="var(--font-mono)">
              target {target} {unit}
            </text>
          </g>
        )}
        {actualPath && <path d={actualPath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" />}
        {forecastPath && <path d={forecastPath} fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="6 4" opacity="0.85" />}
        {points.map((p) => (
          <circle key={`a-${p.date}`} cx={p.x} cy={p.y} r={hover?.date === p.date && !hover?.isForecast ? 5 : 3} fill={hover?.date === p.date && !hover?.isForecast ? color : "var(--surface)"} stroke={color} strokeWidth="1.5" pointerEvents="none" />
        ))}
        {forecastPoints.map((p) => (
          <circle key={`f-${p.date}`} cx={p.x} cy={p.y} r={hover?.date === p.date && hover?.isForecast ? 5 : 2.5} fill={hover?.date === p.date && hover?.isForecast ? color : color} opacity={hover?.date === p.date && hover?.isForecast ? 1 : 0.9} pointerEvents="none" />
        ))}
        {hover && (
          <line x1={hover.x} x2={hover.x} y1={PAD.top} y2={H - PAD.bottom} stroke={color} strokeWidth="1" opacity="0.25" />
        )}
        {(() => {
          const all = [...points.map((p) => ({ ...p, isForecast: false })), ...forecastPoints.map((p) => ({ ...p, isForecast: true }))].sort((a, b) => a.x - b.x);
          return all.map((p, i) => {
            const prevX = i > 0 ? all[i - 1].x : PAD.left;
            const nextX = i < all.length - 1 ? all[i + 1].x : W - PAD.right;
            const x0 = i === 0 ? PAD.left : (prevX + p.x) / 2;
            const x1 = i === all.length - 1 ? W - PAD.right : (p.x + nextX) / 2;
            return <rect key={`hit-${p.date}-${i}`} x={x0} y={PAD.top} width={Math.max(x1 - x0, 1)} height={H - PAD.top - PAD.bottom} fill="transparent" onMouseEnter={() => setHover({ x: p.x, date: p.date, value: p.value, isForecast: p.isForecast })} />;
          });
        })()}
        {xTicks.map((t) => (
          <g key={t.date}>
            <line x1={t.x} x2={t.x} y1={H - PAD.bottom} y2={H - PAD.bottom + 4} stroke="var(--border)" strokeWidth="1" />
            <text x={t.x} y={H - PAD.bottom + 14} textAnchor="middle" fontSize="8" fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
              {t.date.slice(5)}
            </text>
            <text x={t.x} y={H - PAD.bottom + 24} textAnchor="middle" fontSize="7" fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
              +{t.dayOffset}d
            </text>
          </g>
        ))}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 py-1.5 text-xs shadow-md"
          style={{
            left: `${(hover.x / W) * 100}%`,
            top: 52,
            transform: hover.x > W / 2 ? "translateX(-105%)" : "translateX(5%)",
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold" style={{ color }}>
              {hover.value.toFixed(1)} {unit}
            </span>
            <span className="text-[10px] rounded border px-1 py-0.5" style={{ backgroundColor: `${color}14`, borderColor: color, color }}>
              {hover.isForecast ? "Forecast" : "Actual"}
            </span>
          </div>
          <span className="text-text-tertiary">{hover.date}</span>
        </div>
      )}
      <div className="mt-2 flex items-center gap-4 text-[11px] text-text-tertiary">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded" style={{ backgroundColor: color }} /> Actual
        </span>
        {forecast.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border border-dashed" style={{ borderColor: color }} /> Forecast
          </span>
        )}
        <span className="ml-auto font-mono text-[11px]" style={{ color }}>
          {daysTotal !== null ? `+${daysTotal} days to target` : ""}
        </span>
      </div>
    </div>
  );
}

export function TrajectoryPanel({ profile }: { profile: Profile }) {
  const [manualRevisionOpen, setManualRevisionOpen] = useState(false);
  const measurements = useMeasurements(profile.id);
  const entries = useEntries(profile.id);
  const today = todayISO();
  const effectiveProfile = useMemo(() => profileWithLatestMeasurement(profile, measurements), [profile, measurements]);
  const storedRevision = profile.forecastRevision;
  const revision = useMemo(
    () => getValidForecastRevision(storedRevision, measurements),
    [storedRevision, measurements],
  );

  useEffect(() => {
    if (!storedRevision || revision) return;
    clearForecastRevision(profile.id);
  }, [profile.id, revision, storedRevision]);

  const plan = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const e of entries) grouped.set(e.day, (grouped.get(e.day) ?? 0) + e.totalCalories);
    return calculateAdaptivePlan({
      profile: effectiveProfile,
      formulaTdee: tdee(effectiveProfile),
      measurements,
      dailyIntakes: [...grouped.entries()].map(([day, calories]) => ({ day, calories })),
      goal: profile.goal ?? "maintain",
      aggressiveness: profile.dietAggressiveness ?? "moderate",
      activeDietBreak: profile.dietBreak,
      today,
    });
  }, [profile, effectiveProfile, measurements, entries, today]);

  const latest = useMemo(() => getLatestMeasurement(measurements), [measurements]);
  const latestFatEntry = useMemo(() => {
    const withFat = measurements.filter((m) => typeof m.bodyFatPercent === "number");
    return withFat.length ? getLatestMeasurement(withFat) : null;
  }, [measurements]);

  const goal = profile.goal ?? "maintain";
  const aggressiveness = profile.dietAggressiveness ?? "moderate";
  const weeklyRatePlanned = plan.plannedWeeklyRateKg;
  const weeklyRateForForecast = goal === "gain" ? getWeeklyRateKg("gain", aggressiveness) : weeklyRatePlanned || getWeeklyRateKg(goal, aggressiveness);

  const phaseWeeks = measurements.length === 0 ? 0 : plan.consecutiveDeficitWeeks;

  const remainingWeeks = useMemo(() => getNextBreakRemaining(phaseWeeks, 8), [phaseWeeks]);

  const firstMeasurement = useMemo(() => {
    if (measurements.length === 0) return null;
    return [...measurements].sort((a, b) => dayNumber(a.date) - dayNumber(b.date))[0];
  }, [measurements]);

  const originalWeightForecastData = useMemo(() => {
    const baseline = revision
      ? { date: revision.anchorDay, weightKg: revision.weightKg }
      : firstMeasurement;
    if (!baseline || profile.targetWeightKg === undefined || weeklyRateForForecast <= 0 || goal === "maintain") return { points: [] as ForecastPoint[], breaks: [] as BreakRange[] };
    const directionMatchesGoal = goal === "lose" ? profile.targetWeightKg < baseline.weightKg : profile.targetWeightKg > baseline.weightKg;
    if (!directionMatchesGoal) return { points: [] as ForecastPoint[], breaks: [] as BreakRange[] };
    const start = profile.dietBreak?.endDay && today <= profile.dietBreak.endDay ? profile.dietBreak.endDay : baseline.date;
    const startVal = profile.dietBreak?.endDay && today <= profile.dietBreak.endDay ? (latest?.weightKg ?? baseline.weightKg) : baseline.weightKg;
    return generateForecastWithFixedBreaks({
      startValue: startVal,
      targetValue: profile.targetWeightKg,
      weeklyRate: weeklyRateForForecast,
      startDate: start,
      breakEveryWeeks: 8,
      breakWeeks: 2,
      firstBreakAfterWeeks: revision?.firstBreakAfterWeeks ?? 8,
    });
  }, [firstMeasurement, revision, profile.targetWeightKg, weeklyRateForForecast, goal, profile.dietBreak, today, latest]);
  const expectedAtLatest = useMemo(() => {
    if (!latest || originalWeightForecastData.points.length === 0) return null;
    const found = originalWeightForecastData.points.find((p) => p.date === latest.date);
    if (found) return found.value;
    const closest = originalWeightForecastData.points.reduce((prev, curr) => (Math.abs(dayNumber(curr.date) - dayNumber(latest.date)) < Math.abs(dayNumber(prev.date) - dayNumber(latest.date)) ? curr : prev));
    return closest.value;
  }, [latest, originalWeightForecastData]);
  const deviationPercent = useMemo(() => {
    if (!latest || expectedAtLatest === null || expectedAtLatest === 0) return 0;
    return (Math.abs(latest.weightKg - expectedAtLatest) / expectedAtLatest) * 100;
  }, [latest, expectedAtLatest]);
  const deviationKg = useMemo(() => {
    if (!latest || expectedAtLatest === null) return 0;
    return Math.abs(latest.weightKg - expectedAtLatest);
  }, [latest, expectedAtLatest]);
  const showRevisionCard = deviationPercent > 5 && latest?.date !== revision?.anchorDay && profile.forecastRevisionDismissedDay !== latest?.date && !profile.dietBreak;

  const firstFatMeasurement = useMemo(() => {
    const withFat = measurements.filter((m) => typeof m.bodyFatPercent === "number");
    if (withFat.length === 0) return null;
    return [...withFat].sort((a, b) => dayNumber(a.date) - dayNumber(b.date))[0];
  }, [measurements]);

  const originalFatForecastData = useMemo(() => {
    const baseline = revision?.bodyFatPercent !== undefined
      ? { date: revision.anchorDay, bodyFatPercent: revision.bodyFatPercent }
      : firstFatMeasurement;
    if (!baseline || profile.targetBodyFatPercent === undefined) return { points: [] as ForecastPoint[], breaks: [] as BreakRange[] };
    const baselineWeight = revision?.weightKg ?? firstMeasurement?.weightKg;
    const wDiff = baselineWeight !== undefined && profile.targetWeightKg !== undefined ? Math.abs(profile.targetWeightKg - baselineWeight) : 0;
    const fDiff = Math.abs(profile.targetBodyFatPercent - baseline.bodyFatPercent!);
    let r = 0.35;
    if (wDiff > 0 && weeklyRateForForecast > 0) {
      r = weeklyRateForForecast * (fDiff / wDiff);
      if (!Number.isFinite(r) || r < 0.15) r = 0.25;
      if (r > 0.6) r = 0.6;
    }
    return generateForecastWithFixedBreaks({
      startValue: baseline.bodyFatPercent!,
      targetValue: profile.targetBodyFatPercent,
      weeklyRate: r,
      startDate: baseline.date,
      breakEveryWeeks: 8,
      breakWeeks: 2,
      firstBreakAfterWeeks: revision?.firstBreakAfterWeeks ?? 8,
    });
  }, [firstFatMeasurement, firstMeasurement, revision, profile.targetWeightKg, profile.targetBodyFatPercent, weeklyRateForForecast]);

  const displayWeightForecast = originalWeightForecastData;
  const displayFatForecast = originalFatForecastData;

  function reviseForecast() {
    if (!latest) return;
    upsertProfile({
      ...profile,
      forecastRevision: {
        anchorDay: latest.date,
        weightKg: latest.weightKg,
        bodyFatPercent: latestFatEntry?.date === latest.date ? latestFatEntry.bodyFatPercent : undefined,
        firstBreakAfterWeeks: remainingWeeks,
        revisedAt: new Date().toISOString(),
      },
      forecastRevisionDismissedDay: undefined,
    });
  }

  function dismissRevision() {
    if (!latest) return;
    upsertProfile({ ...profile, forecastRevisionDismissedDay: latest.date });
  }

  const weightActual = useMemo(
    () => [...measurements].sort((a, b) => dayNumber(a.date) - dayNumber(b.date)).map((m) => ({ date: m.date, value: m.weightKg })),
    [measurements],
  );
  const fatActual = useMemo(
    () =>
      [...measurements]
        .filter((m) => typeof m.bodyFatPercent === "number")
        .sort((a, b) => dayNumber(a.date) - dayNumber(b.date))
        .map((m) => ({ date: m.date, value: m.bodyFatPercent! })),
    [measurements],
  );

  const hasWeightTarget = profile.targetWeightKg !== undefined;
  const hasFatTarget = profile.targetBodyFatPercent !== undefined;

  if (!hasWeightTarget && !hasFatTarget) {
    return (
      <div className="space-y-5">
        <Card className="p-6">
          <h3 className="text-sm font-semibold text-text-primary">Advanced Progress</h3>
          <p className="mt-1 text-xs text-text-tertiary">Set a target weight or target body fat in your profile to see the logarithmic forecast compared to actual measurements.</p>
        </Card>
        <ReportExport profile={profile} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Advanced Progress</p>
        <h2 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          Actual vs forecast
        </h2>
        <p className="mt-1 text-xs text-text-tertiary">Logarithmic projection starts fast then slows, compared to your actual check ins. Dates and day counts are shown per chart.</p>
      </Card>

      {showRevisionCard && (
        <Card className="border-warning/30 bg-warning/5 p-4">
          <h3 className="text-sm font-semibold text-text-primary">Forecast deviation detected</h3>
          <p className="mt-1 text-xs text-text-secondary">
            The forecast expected {expectedAtLatest?.toFixed(1) ?? "not available"} kg, while the latest measurement is {latest?.weightKg ?? "not available"} kg. The difference is {deviationPercent.toFixed(1)} percent ({deviationKg.toFixed(1)} kg). Revise the remaining slope from this measurement?
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={reviseForecast}
              className="rounded-[var(--radius-sm)] bg-accent px-3 py-1.5 text-xs font-semibold text-[#071019] hover:bg-accent-hover"
            >
              Revise forecast
            </button>
            <button
              type="button"
              onClick={dismissRevision}
              className="rounded-[var(--radius-sm)] border border-border bg-surface-raised px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
            >
              Keep current forecast
            </button>
          </div>
        </Card>
      )}
      {revision && (
        <Card className="border-success/20 bg-success/10 p-3 text-xs text-success">Forecast revised from the {revision.anchorDay} measurement. This revision is saved to the profile.</Card>
      )}

      <ForecastChart
        title="Weight"
        unit="kg"
        actual={weightActual}
        forecast={displayWeightForecast.points}
        breaks={displayWeightForecast.breaks}
        target={profile.targetWeightKg}
        color="var(--accent)"
      />

      <ForecastChart
        title="Body fat"
        unit="%"
        actual={fatActual}
        forecast={displayFatForecast.points}
        breaks={displayFatForecast.breaks}
        target={profile.targetBodyFatPercent}
        color="var(--warning)"
      />

      {displayWeightForecast.points.length > 0 && (
        <Card className="p-4">
          <h3 className="text-sm font-semibold text-text-primary">Forecast details</h3>
          <p className="mt-1 text-xs text-text-tertiary">
            Weight forecast from {displayWeightForecast.points[0]?.date} to {displayWeightForecast.points[displayWeightForecast.points.length - 1]?.date} · {displayWeightForecast.points[displayWeightForecast.points.length - 1]?.dayOffset} days · initial rate {weeklyRateForForecast} kg per week · target {profile.targetWeightKg} kg · {displayWeightForecast.breaks.length} maintenance break
            {displayWeightForecast.breaks.length !== 1 ? "s" : ""} every 8 weeks · week {phaseWeeks} of this phase · next break in {remainingWeeks} weeks
          </p>
          {displayFatForecast.points.length > 0 && (
            <p className="mt-1 text-xs text-text-tertiary">
              Body fat forecast from {displayFatForecast.points[0]?.date} to {displayFatForecast.points[displayFatForecast.points.length - 1]?.date} · {displayFatForecast.points[displayFatForecast.points.length - 1]?.dayOffset} days · target {profile.targetBodyFatPercent}% · {displayFatForecast.breaks.length} break
              {displayFatForecast.breaks.length !== 1 ? "s" : ""}
            </p>
          )}
        </Card>
      )}

      {latest && (
        <Card className="border-accent/20 bg-accent/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Manual forecast revision</h3>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-tertiary">
                Use the latest measurement as the new starting point when the forecast does not reflect your progress.
              </p>
            </div>
            <Button type="button" variant="danger" size="sm" onClick={() => setManualRevisionOpen(true)}>
              Revise from latest measurement
            </Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={manualRevisionOpen}
        title="Revise the forecast?"
        description={latest ? `The forecast will restart from your latest measurement of ${latest.weightKg} kg on ${latest.date}. Your target and planned pace will stay the same.` : ""}
        confirmLabel="Revise forecast"
        onConfirm={() => {
          reviseForecast();
          setManualRevisionOpen(false);
        }}
        onCancel={() => setManualRevisionOpen(false)}
      />

      <ReportExport profile={profile} />
    </div>
  );
}
