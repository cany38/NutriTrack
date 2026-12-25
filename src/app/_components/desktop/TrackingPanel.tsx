"use client";

import { useMemo, useState } from "react";
import type { Profile, WeightMeasurement } from "@/lib/storage";
import { clearForecastRevision, saveMeasurements, upsertProfile, useMeasurements } from "@/lib/storage";
import { calculateWeightTrend, estimateTargetDate, getLatestMeasurement, getMeasurementReminder, getTrendMismatchRecommendation, isFutureMeasurementDate } from "@/lib/tracking";
import { getNextBreakRemaining, getValidForecastRevision } from "@/lib/forecast";
import type { AdaptiveResult } from "@/lib/adaptive";
import { suggestDietBreakRange, TAPER_GRACE_WEEKS } from "@/lib/adaptive";
import { sanitizeDecimalInput } from "@/lib/format";
import { Button, ConfirmDialog, Input, TrashIcon } from "./ui";
import { WeightTrendChart } from "./WeightTrendChart";
import ActivityBalancePanel from "./ActivityBalancePanel";

function todayISO() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDate(value: string | null) {
  if (!value) return "Not enough data";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatMeasurementDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function weightDeltaTone(delta: number, goal: Profile["goal"]): string {
  if (Math.abs(delta) < 0.05) return "border-border bg-surface-overlay text-text-tertiary";
  const favorable = goal === "gain" ? delta > 0 : goal === "lose" ? delta < 0 : false;
  if (favorable) return "border-success/20 bg-success/10 text-success";
  if (goal === "maintain") return "border-warning/20 bg-warning/10 text-warning";
  return "border-danger/20 bg-danger/10 text-danger";
}

interface ProgressProps {
  profile: Profile;
  adherence: number | null;
  plan: AdaptiveResult;
  remainingDays: number | null;
}

export function ProgressPanel({ profile, adherence, plan, remainingDays }: ProgressProps) {
  const measurements = useMeasurements(profile.id);
  const [breakDismissed, setBreakDismissed] = useState(false);
  const trend = useMemo(() => calculateWeightTrend(measurements, 28), [measurements]);
  const last = useMemo(() => getLatestMeasurement(measurements), [measurements]);
  const goal = profile.goal ?? "maintain";
  const plannedRate = plan.plannedWeeklyRateKg;
  const targetDate = profile.targetWeightKg && last
    ? estimateTargetDate(last.weightKg, profile.targetWeightKg, trend, plannedRate, todayISO())
    : null;
  const mismatch = trend !== null && plannedRate > 0 ? getTrendMismatchRecommendation(goal, trend, plannedRate, adherence) : { mismatch: false };
  const reminder = getMeasurementReminder(last?.date ?? null, todayISO());
  const phaseWeeks = measurements.length === 0 ? 0 : plan.consecutiveDeficitWeeks;
  const remainingWeeks = useMemo(() => getNextBreakRemaining(phaseWeeks, 8), [phaseWeeks]);
  const taper = plan.deficitTaper;
  const showTaper = goal === "lose" && !plan.onDietBreak && taper.weeksInDeficit > 0;

  function startDietBreak() {
    upsertProfile({ ...profile, dietBreak: suggestDietBreakRange(todayISO(), 2) });
    setBreakDismissed(false);
  }

  function endDietBreak() {
    upsertProfile({ ...profile, dietBreak: undefined });
  }

  return (
    <section className="space-y-5">
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-accent/15 bg-gradient-to-br from-accent/5 via-surface to-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Progress</p>
            <h2 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Weight and pace</h2>
            <p className="mt-1 text-xs text-text-tertiary">Add a measurement whenever you want. Weekly is recommended for a useful trend.</p>
          </div>
          <div className="rounded-[var(--radius-sm)] border border-accent/15 bg-accent/8 px-3 py-2 text-right">
            <p className="text-[11px] text-text-tertiary">Planned pace</p>
            <p className="font-mono text-sm font-semibold text-accent">{goal === "maintain" ? "Maintain" : `${goal === "lose" ? "" : "+"}${plannedRate} kg per week`}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-[var(--radius-sm)] border border-accent/15 bg-surface-raised/80 p-4"><div className="mb-3 h-1 w-8 rounded-full bg-accent" /><p className="text-xs text-text-tertiary">Latest weight</p><p className="mt-1 font-mono text-xl text-text-primary">{last ? `${last.weightKg} kg` : "Not measured"}</p><p className="text-[11px] text-text-tertiary">{last ? <>{formatDate(last.date)}<span className={reminder ? "ml-1.5 text-accent" : "ml-1.5 text-success"}>· {reminder ? "Check in due" : "Up to date"}</span></> : "Add your first check in"}</p></div>
          <div className="rounded-[var(--radius-sm)] border border-success/15 bg-surface-raised/80 p-4"><div className="mb-3 h-1 w-8 rounded-full bg-success" /><p className="text-xs text-text-tertiary">Measured trend</p><p className="mt-1 font-mono text-xl text-text-primary">{trend === null ? "Not enough data" : `${trend > 0 ? "+" : ""}${trend.toFixed(2)} kg`}</p><p className="text-[11px] text-text-tertiary">per week. {measurements.length < 2 ? "Two check ins needed" : "Based on recent check ins"}</p></div>
          <div className="rounded-[var(--radius-sm)] border border-warning/15 bg-surface-raised/80 p-4"><div className="mb-3 h-1 w-8 rounded-full bg-warning" /><p className="text-xs text-text-tertiary">Estimated TDEE</p><p className="mt-1 font-mono text-xl text-text-primary">{plan.estimatedTdee}</p><p className="text-[11px] text-text-tertiary">kcal per day, {plan.tdeeConfidence} confidence</p></div>
          <div className="rounded-[var(--radius-sm)] border border-protein/15 bg-surface-raised/80 p-4"><div className="mb-3 h-1 w-8 rounded-full bg-protein" /><p className="text-xs text-text-tertiary">Target date</p><p className="mt-1 font-mono text-xl text-text-primary">{formatDate(targetDate)}</p><p className="text-[11px] text-text-tertiary">{profile.targetWeightKg ? `toward ${profile.targetWeightKg} kg` : "Set an optional target weight"}</p></div>
          <div className="rounded-[var(--radius-sm)] border border-accent/20 bg-gradient-to-br from-accent/10 to-surface-raised/80 p-4"><div className="mb-3 h-1 w-8 rounded-full bg-accent" /><p className="text-xs text-text-tertiary">Remaining days</p><p className="mt-1 font-mono text-xl text-accent">{remainingDays === null ? "Not available" : remainingDays === 0 ? "Complete" : remainingDays}</p><p className="text-[11px] text-text-tertiary">{remainingDays === null ? "Set a target and pace" : remainingDays === 0 ? "Target reached" : "at your current pace"}</p></div>
        </div>

        <div className="mt-5 rounded-[var(--radius-md)] border border-border bg-surface/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">Weight trend</h3>
            {plan.muscleLossRisk !== "low" && goal === "lose" && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${plan.muscleLossRisk === "elevated" ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning"}`}>
                Muscle loss risk: {plan.muscleLossRisk}
              </span>
            )}
          </div>
          <WeightTrendChart measurements={measurements} daysWindow={30} hideTarget />
        </div>
      </div>

      {showTaper && (
        <div className="rounded-[var(--radius-md)] border border-success/20 bg-success/5 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Deficit easing</h3>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                {taper.addedBackKcal > 0
                  ? `Week ${taper.weeksInDeficit} of your deficit. Your target now sits ${taper.addedBackKcal} kcal above the deficit you opened with, because a long diet burns less than the formula predicts and a fixed deficit starts taking muscle instead of fat.`
                  : `Week ${taper.weeksInDeficit} of your deficit. The full deficit holds for the first ${TAPER_GRACE_WEEKS} weeks, then your target starts climbing each week so the loss keeps coming from fat.`}
              </p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-success/20 bg-surface-raised/80 px-3 py-2 text-right">
              <p className="text-[11px] text-text-tertiary">Next week</p>
              <p className="font-mono text-sm font-semibold text-success">
                {taper.atFloor ? "Holds here" : `+${taper.nextIncreaseKcal} kcal`}
              </p>
            </div>
          </div>
        </div>
      )}

      {plan.onDietBreak && (
        <div role="status" className="rounded-[var(--radius-md)] border border-accent/30 bg-accent-muted p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Diet break active</h3>
              <p className="mt-1 text-xs text-text-secondary">Maintenance calories until {formatDate(profile.dietBreak?.endDay ?? null)}. The calorie deficit is intentionally paused during this period.</p>
            </div>
            <Button variant="secondary" size="sm" onClick={endDietBreak}>End break early</Button>
          </div>
        </div>
      )}

      {!plan.onDietBreak && plan.dietBreakSuggested && !breakDismissed && (
        <div role="status" className="rounded-[var(--radius-md)] border border-warning/30 bg-warning/5 p-4">
          <h3 className="text-sm font-semibold text-text-primary">Diet break recommended</h3>
          <p className="mt-1 text-xs text-text-secondary">
            Your deficit has been running {phaseWeeks} weeks. {remainingWeeks === 0 ? "A maintenance period is available now." : `Next planned period in ${remainingWeeks} weeks.`} You can pause the deficit for 2 weeks before continuing.
          </p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={startDietBreak}>Start 2 week break</Button>
            <Button variant="ghost" size="sm" onClick={() => setBreakDismissed(true)}>Not now</Button>
          </div>
        </div>
      )}
      {!plan.onDietBreak && !plan.dietBreakSuggested && phaseWeeks > 0 && (
        <div className="rounded-[var(--radius-md)] border border-border bg-surface p-3 text-xs text-text-tertiary">
          Next maintenance break in {remainingWeeks} weeks · week {phaseWeeks} of 8 in this phase
        </div>
      )}

      {plan.warnings.length > 0 && (
        <div className="space-y-2">
          {plan.warnings.map((warning) => (
            <p key={warning} className="rounded-[var(--radius-md)] border border-border bg-surface p-3 text-xs text-text-secondary">{warning}</p>
          ))}
        </div>
      )}

      <div className="rounded-[var(--radius-md)] border border-border bg-gradient-to-br from-surface-raised to-surface p-4">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-text-primary">Weekly adherence</h3><span className="font-mono text-sm text-accent">{adherence === null ? "Not enough data" : `${Math.round(adherence)}%`}</span></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-overlay"><div className={`h-full transition-all ${adherence === null ? "bg-surface-overlay" : adherence >= 80 ? "bg-success" : adherence >= 50 ? "bg-warning" : "bg-danger"}`} style={{ width: `${adherence ?? 0}%` }} /></div>
        <p className="mt-2 text-xs text-text-tertiary">Scored over seven calendar days. Unlogged days count as zero. Magnitude matters.</p>
      </div>

      {mismatch.mismatch && (
        <div role="status" className="rounded-[var(--radius-md)] border border-accent/30 bg-accent-muted p-4">
          <h3 className="text-sm font-semibold text-text-primary">Review your pace</h3>
          <p className="mt-1 text-xs text-text-secondary">{mismatch.message}</p>
        </div>
      )}
    </section>
  );
}

export function MeasurementForm({ profile, day, baseTarget }: { profile: Profile; day: string; baseTarget: number }) {
  const measurements = useMeasurements(profile.id);
  const [weight, setWeight] = useState("");
  const [bodyFat, setBodyFat] = useState("");
  // The form opens on the viewed day so a past gap can be filled directly.
  // Dashboard remounts this form per day, so no effect sync is needed and the
  // banner clears on save because reminders are derived from measurements.
  const [date, setDate] = useState(() => (day > todayISO() ? todayISO() : day));
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [measurementToDelete, setMeasurementToDelete] = useState<WeightMeasurement | null>(null);

  function addMeasurement() {
    const parsedWeight = Number(weight);
    const parsedBodyFat = bodyFat ? Number(bodyFat) : undefined;
    setSuccess(null);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) { setError("Enter a valid weight."); return; }
    if (parsedBodyFat !== undefined && (!Number.isFinite(parsedBodyFat) || parsedBodyFat <= 0 || parsedBodyFat > 70)) { setError("Body fat must be between 1 and 70%."); return; }
    if (isFutureMeasurementDate(date, todayISO())) { setError("Date cannot be in the future."); return; }
    const measurement: WeightMeasurement = { profileId: profile.id, date, weightKg: parsedWeight, bodyFatPercent: parsedBodyFat };
    const changesForecastAnchor = profile.forecastRevision?.anchorDay === date && !getValidForecastRevision(profile.forecastRevision, [measurement]);
    const next = [...measurements.filter((item) => item.date !== date), measurement].sort((a, b) => a.date.localeCompare(b.date));
    try {
      saveMeasurements(profile.id, next);
      const latestBeforeSave = getLatestMeasurement(measurements);
      if (!latestBeforeSave || date >= latestBeforeSave.date) {
        upsertProfile({
          ...profile,
          metrics: {
            ...profile.metrics,
            weightKg: parsedWeight,
            bodyFatPercent: parsedBodyFat ?? profile.metrics.bodyFatPercent,
          },
        });
      }
      if (changesForecastAnchor) clearForecastRevision(profile.id);
      setWeight(""); setBodyFat(""); setError(null); setSuccess("Measurement saved. Your progress summary is up to date.");
    } catch {
      setError("Could not save this measurement locally.");
    }
  }

  function deleteMeasurement() {
    if (!measurementToDelete) return;

    const wasLatest = measurementToDelete.date === latest?.date;
    const deletesForecastAnchor = measurementToDelete.date === profile.forecastRevision?.anchorDay;
    const next = measurements.filter((item) => item.date !== measurementToDelete.date);
    try {
      saveMeasurements(profile.id, next);
      const replacement = wasLatest && next.length > 0 ? getLatestMeasurement(next) : null;
      if (replacement) {
        upsertProfile({
          ...profile,
          metrics: {
            ...profile.metrics,
            weightKg: replacement.weightKg,
            bodyFatPercent: replacement.bodyFatPercent ?? profile.metrics.bodyFatPercent,
          },
        });
      }
      if (deletesForecastAnchor) clearForecastRevision(profile.id);
      setMeasurementToDelete(null);
      setSuccess("Measurement deleted. Your progress summary is up to date.");
      setError(null);
    } catch {
      setError("Could not delete this measurement locally.");
    }
  }

  const sorted = [...measurements].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0];
  const oldestVisible = sorted[Math.min(sorted.length, 12) - 1];
  const visibleChange = latest && oldestVisible ? latest.weightKg - oldestVisible.weightKg : 0;

  return (
    <section className="space-y-5">
      <div className="overflow-hidden rounded-[var(--radius-md)] border border-accent/15 bg-gradient-to-r from-accent/8 via-surface to-surface p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Daily check in</p>
        <h2 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Measurements and activity</h2>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-tertiary">Record movement and caffeine daily. Add body measurements whenever you have a useful check in.</p>
      </div>

      <ActivityBalancePanel key={`${profile.id}:${day}`} profile={profile} day={day} baseTarget={baseTarget} />

      <div data-testid="measurement-section" className="grid scroll-mt-20 items-start gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-accent/20 bg-gradient-to-br from-[#101c25] via-surface to-surface">
          <div className="relative overflow-hidden border-b border-border p-5 sm:p-6">
            <div className="pointer-events-none absolute right-0 top-0 h-32 w-32 translate-x-1/3 -translate-y-1/3 rounded-full bg-accent/12 blur-2xl" />
            <div className="relative flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.13em] text-accent">Body check in</p>
                <h3 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Add measurement</h3>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-text-tertiary">Weigh in under similar conditions for a cleaner trend.</p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-accent/20 bg-accent/10 text-accent">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 20h14a2 2 0 002-2V8a5 5 0 00-5-5H8a5 5 0 00-5 5v10a2 2 0 002 2zM8 9a4 4 0 018 0M12 9l2-2" /></svg>
              </div>
            </div>
            <div className="relative mt-5 grid grid-cols-2 gap-2">
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3">
                <p className="text-[10px] uppercase tracking-[0.1em] text-text-tertiary">Current weight</p>
                <p className="mt-1 font-mono text-lg font-semibold text-text-primary">{profile.metrics.weightKg} <span className="text-xs font-medium text-text-tertiary">kg</span></p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3">
                <p className="text-[10px] uppercase tracking-[0.1em] text-text-tertiary">Current body fat</p>
                <p className="mt-1 font-mono text-lg font-semibold text-text-primary">{profile.metrics.bodyFatPercent ?? "Not set"}{profile.metrics.bodyFatPercent !== undefined && <span className="text-xs font-medium text-text-tertiary">%</span>}</p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6">
            <Input label="Measurement date" name="measurementDate" type="date" value={date} max={todayISO()} onChange={(event) => { setDate(event.target.value); setSuccess(null); }} />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-accent/15 bg-accent/5 p-3.5">
                <Input label="Weight" name="measurementWeight" type="text" inputMode="decimal" value={weight} onChange={(event) => { setWeight(sanitizeDecimalInput(event.target.value)); setSuccess(null); }} suffix="kg" hint="Use one decimal at most" placeholder={String(profile.metrics.weightKg)} />
              </div>
              <div className="rounded-[var(--radius-md)] border border-warning/15 bg-warning/5 p-3.5">
                <Input label="Body fat" name="measurementBodyFat" type="text" inputMode="decimal" value={bodyFat} onChange={(event) => { setBodyFat(sanitizeDecimalInput(event.target.value)); setSuccess(null); }} suffix="%" hint="Optional, use one decimal" placeholder={profile.metrics.bodyFatPercent === undefined ? "Optional" : String(profile.metrics.bodyFatPercent)} />
              </div>
            </div>
            <Button type="button" className="mt-5 w-full" onClick={addMeasurement}>Save measurement</Button>
            {error && <p role="alert" className="mt-3 rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg p-3 text-xs text-danger">{error}</p>}
            {success && <p role="status" className="mt-3 rounded-[var(--radius-sm)] border border-success/20 bg-success/8 p-3 text-xs text-success">{success}</p>}
          </div>
        </div>

        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-gradient-to-br from-surface-raised/80 to-surface">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5 sm:p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.13em] text-warning">Body timeline</p>
              <h3 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Measurement history</h3>
              <p className="mt-1 text-xs text-text-tertiary">Your latest 12 check ins, with change from the previous entry.</p>
            </div>
            {sorted.length > 0 && (
              <div className="flex gap-2">
                <div className="rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 text-right"><p className="text-[9px] uppercase tracking-wider text-text-tertiary">Entries</p><p className="font-mono text-sm font-semibold text-text-primary">{sorted.length}</p></div>
                <div className="rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 text-right"><p className="text-[9px] uppercase tracking-wider text-text-tertiary">Visible change</p><p className={`font-mono text-sm font-semibold ${visibleChange < 0 ? "text-success" : visibleChange > 0 ? "text-warning" : "text-text-primary"}`}>{visibleChange > 0 ? "+" : ""}{visibleChange.toFixed(1)} kg</p></div>
              </div>
            )}
          </div>
          <div className="p-4 sm:p-5">
            {sorted.length === 0 ? (
              <div className="flex min-h-64 flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface/50 px-5 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-accent/20 bg-accent/10 text-accent"><svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M8 6h10v10" /></svg></div>
                <p className="mt-4 text-sm font-semibold text-text-primary">Your timeline starts here</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-text-tertiary">Add your first measurement to begin seeing changes between check ins.</p>
              </div>
            ) : (
              <ul role="list" className="relative space-y-2 before:absolute before:bottom-5 before:left-[19px] before:top-5 before:w-px before:bg-border">
                {sorted.slice(0, 12).map((measurement, index) => {
                  const older = sorted[index + 1];
                  const delta = older ? measurement.weightKg - older.weightKg : null;
                  return (
                    <li key={measurement.date} className={`relative grid grid-cols-[40px_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-[var(--radius-md)] border p-3.5 transition-colors ${index === 0 ? "border-accent/25 bg-accent/7" : "border-border bg-surface/65 hover:border-border-strong"}`}>
                      <div className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-full border font-mono text-[10px] font-semibold ${index === 0 ? "border-accent/35 bg-accent text-[#071019]" : "border-border-strong bg-surface-raised text-text-tertiary"}`}>{String(sorted.length - index).padStart(2, "0")}</div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><p className="text-xs font-medium text-text-secondary">{formatMeasurementDate(measurement.date)}</p>{index === 0 && <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-accent">Latest</span>}</div>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-xl font-bold text-text-primary">{measurement.weightKg}</span><span className="text-xs text-text-tertiary">kg</span>
                          {delta !== null && <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${weightDeltaTone(delta, profile.goal)}`}>{delta > 0 ? "+" : ""}{delta.toFixed(1)} kg</span>}
                        </div>
                      </div>
                       <div className={`min-w-[72px] rounded-[var(--radius-sm)] border px-3 py-2 text-right ${measurement.bodyFatPercent !== undefined ? "border-warning/20 bg-warning/8" : "border-border bg-surface"}`}>
                         <p className="text-[9px] uppercase tracking-wider text-text-tertiary">Body fat</p>
                         <p className={`mt-0.5 font-mono text-sm font-semibold ${measurement.bodyFatPercent !== undefined ? "text-warning" : "text-text-tertiary"}`}>{measurement.bodyFatPercent !== undefined ? `${measurement.bodyFatPercent}%` : "Not set"}</p>
                       </div>
                       <Button
                         type="button"
                         variant="ghost"
                         size="xs"
                         className="h-9 w-9 shrink-0 px-0 text-text-tertiary hover:text-danger"
                         aria-label={`Delete measurement from ${formatMeasurementDate(measurement.date)}`}
                         title="Delete measurement"
                         onClick={() => setMeasurementToDelete(measurement)}
                       >
                         <TrashIcon className="h-4 w-4" />
                       </Button>
                     </li>
                   );
                 })}
               </ul>
             )}
           </div>
         </div>
       </div>
       <ConfirmDialog
         open={measurementToDelete !== null}
         title="Delete this measurement?"
         description={measurementToDelete ? `${formatMeasurementDate(measurementToDelete.date)} measurement will be permanently removed from your history.` : ""}
         onConfirm={deleteMeasurement}
         onCancel={() => setMeasurementToDelete(null)}
       />
     </section>
  );
}
