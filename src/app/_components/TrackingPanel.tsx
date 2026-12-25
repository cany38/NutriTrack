"use client";

import { useMemo, useState } from "react";
import type { Profile, WeightMeasurement } from "@/lib/storage";
import { clearForecastRevision, saveMeasurements, upsertProfile, useMeasurements } from "@/lib/storage";
import { calculateWeightTrend, estimateTargetDate, getLatestMeasurement, getMeasurementReminder, getTrendMismatchRecommendation, isFutureMeasurementDate } from "@/lib/tracking";
import { getNextBreakRemaining, getValidForecastRevision } from "@/lib/forecast";
import type { AdaptiveResult } from "@/lib/adaptive";
import { suggestDietBreakRange, TAPER_GRACE_WEEKS } from "@/lib/adaptive";
import { sanitizeDecimalInput } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { Button, ConfirmDialog, Input, TrashIcon } from "./ui";
import { Notice } from "./DayNotices";
import { WeightTrendChart } from "./WeightTrendChart";
import ActivityBalancePanel from "./ActivityBalancePanel";

function todayISO() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function weightDeltaTone(delta: number, goal: Profile["goal"]): string {
  if (Math.abs(delta) < 0.05) return "bg-surface-overlay text-text-tertiary";
  const favorable = goal === "gain" ? delta > 0 : goal === "lose" ? delta < 0 : false;
  if (favorable) return "bg-success/12 text-success";
  if (goal === "maintain") return "bg-warning/12 text-warning";
  return "bg-danger/12 text-danger";
}

const CONFIDENCE: Record<AdaptiveResult["tdeeConfidence"], MessageKey> = {
  low: "progress.confidence.low",
  medium: "progress.confidence.medium",
  high: "progress.confidence.high",
};

function Stat({ label, value, detail, tone = "text-text-primary", numeric = true }: { label: string; value: string; detail?: React.ReactNode; tone?: string; numeric?: boolean }) {
  return (
    <div className="min-w-0 rounded-[var(--radius-lg)] bg-surface-raised p-4">
      <p className="truncate text-[13px] text-text-tertiary">{label}</p>
      <p className={`mt-1 truncate text-xl font-semibold tabular-nums ${numeric ? "font-mono" : ""} ${tone}`}>{value}</p>
      {detail && <p className="mt-0.5 text-xs leading-snug text-text-tertiary">{detail}</p>}
    </div>
  );
}

interface ProgressProps {
  profile: Profile;
  adherence: number | null;
  plan: AdaptiveResult;
  remainingDays: number | null;
}

export function ProgressPanel({ profile, adherence, plan, remainingDays }: ProgressProps) {
  const { t, message, number, day } = useI18n();
  const measurements = useMeasurements(profile.id);
  const [breakDismissed, setBreakDismissed] = useState(false);
  const trend = useMemo(() => calculateWeightTrend(measurements, 28), [measurements]);
  const last = useMemo(() => getLatestMeasurement(measurements), [measurements]);
  const goal = profile.goal ?? "maintain";
  const plannedRate = plan.plannedWeeklyRateKg;
  const targetDate = profile.targetWeightKg && last
    ? estimateTargetDate(last.weightKg, profile.targetWeightKg, trend, plannedRate, todayISO())
    : null;
  const mismatch = trend !== null && plannedRate > 0 ? getTrendMismatchRecommendation(goal, trend, plannedRate, adherence) : { mismatch: false as const };
  const reminder = getMeasurementReminder(last?.date ?? null, todayISO());
  const phaseWeeks = measurements.length === 0 ? 0 : plan.consecutiveDeficitWeeks;
  const remainingWeeks = useMemo(() => getNextBreakRemaining(phaseWeeks, 8), [phaseWeeks]);
  const taper = plan.deficitTaper;
  const showTaper = goal === "lose" && !plan.onDietBreak && taper.weeksInDeficit > 0;
  const longDate = (value: string) => day(value, { day: "numeric", month: "short", year: "numeric" });
  const kg = (value: number, digits = 1) => number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });

  function startDietBreak() {
    upsertProfile({ ...profile, dietBreak: suggestDietBreakRange(todayISO(), 2) });
    setBreakDismissed(false);
  }

  function endDietBreak() {
    upsertProfile({ ...profile, dietBreak: undefined });
  }

  function mismatchText(): string {
    if (!("kind" in mismatch) || !mismatch.kind) return "";
    const params = { trend: kg(Math.abs(trend ?? 0), 2), planned: kg(plannedRate, 2) };
    const prefix = goal === "gain" ? "progress.mismatch.gain" : "progress.mismatch.lose";
    const head = t(`${prefix}.${mismatch.kind}` as MessageKey, params);
    const tail = mismatch.kind === "faster"
      ? ""
      : mismatch.strongAdherence
        ? t(goal === "gain" ? "progress.mismatch.raiseTarget" : "progress.mismatch.lowerTarget")
        : t("progress.mismatch.checkLogging");
    return tail ? `${head} ${tail}` : head;
  }

  const adherenceTone = adherence === null ? "bg-surface-overlay" : adherence >= 80 ? "bg-success" : adherence >= 50 ? "bg-warning" : "bg-danger";

  return (
    <section className="space-y-4" aria-label={t("screen.progress")}>
      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("progress.title")}</h2>
            <p className="mt-0.5 text-[13px] text-text-tertiary">{t("progress.subtitle")}</p>
          </div>
          <p className="shrink-0 rounded-full bg-accent-muted px-3 py-1.5 font-mono text-[13px] font-semibold text-accent">
            {goal === "maintain" ? t("progress.maintain") : t(goal === "lose" ? "progress.paceLose" : "progress.paceGain", { rate: kg(plannedRate, 2) })}
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Stat
            label={t("progress.latestWeight")}
            numeric={Boolean(last)}
            value={last ? `${kg(last.weightKg)} kg` : t("progress.notMeasured")}
            detail={last ? (
              <>
                {longDate(last.date)} · <span className={reminder ? "text-accent" : "text-success"}>{reminder ? t("progress.checkInDue") : t("progress.upToDate")}</span>
              </>
            ) : t("progress.firstCheckIn")}
          />
          <Stat
            label={t("progress.trend")}
            numeric={trend !== null}
            value={trend === null ? t("progress.notEnoughData") : `${trend > 0 ? "+" : ""}${kg(trend, 2)} kg`}
            detail={measurements.length < 2 ? t("progress.trendNeedsTwo") : t("progress.perWeek")}
          />
          <Stat
            label={t("progress.tdee")}
            value={`${number(plan.estimatedTdee)}`}
            detail={t("progress.tdeeDetail", { confidence: t(CONFIDENCE[plan.tdeeConfidence]) })}
          />
          <Stat
            label={t("progress.targetDate")}
            numeric={false}
            value={targetDate ? longDate(targetDate) : t("progress.notEnoughData")}
            detail={profile.targetWeightKg ? t("progress.toward", { kg: kg(profile.targetWeightKg) }) : t("progress.setTarget")}
          />
          <div className="col-span-2">
            <Stat
              label={t("progress.remainingDays")}
              numeric={remainingDays !== null && remainingDays > 0}
              tone="text-accent"
              value={remainingDays === null ? t("progress.notAvailable") : remainingDays === 0 ? t("progress.complete") : number(remainingDays)}
              detail={remainingDays === null ? t("progress.setTargetPace") : remainingDays === 0 ? t("progress.targetReached") : t("progress.atCurrentPace")}
            />
          </div>
        </div>
      </div>

      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("progress.chartTitle")}</h3>
          {plan.muscleLossRisk !== "low" && goal === "lose" && (
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${plan.muscleLossRisk === "elevated" ? "bg-danger/12 text-danger" : "bg-warning/12 text-warning"}`}>
              {t(plan.muscleLossRisk === "elevated" ? "progress.muscleRiskElevated" : "progress.muscleRiskModerate")}
            </span>
          )}
        </div>
        <WeightTrendChart measurements={measurements} daysWindow={30} hideTarget />
      </div>

      {showTaper && (
        <Notice tone="success" title={t("progress.taper.title")}>
          <p>
            {taper.addedBackKcal > 0
              ? t("progress.taper.easing", { week: taper.weeksInDeficit, kcal: taper.addedBackKcal })
              : t("progress.taper.holding", { week: taper.weeksInDeficit, grace: TAPER_GRACE_WEEKS })}
          </p>
          <p className="mt-2 font-mono text-[13px] font-semibold text-success">
            {taper.atFloor ? t("progress.taper.atFloor") : t("progress.taper.nextWeek", { kcal: taper.nextIncreaseKcal })}
          </p>
        </Notice>
      )}

      {plan.onDietBreak && (
        <Notice tone="info" title={t("progress.break.activeTitle")}>
          <p>{t("progress.break.activeBody", { date: profile.dietBreak?.endDay ? longDate(profile.dietBreak.endDay) : t("progress.notEnoughData") })}</p>
          <Button variant="secondary" size="md" className="mt-3" onClick={endDietBreak}>{t("progress.break.end")}</Button>
        </Notice>
      )}

      {!plan.onDietBreak && plan.dietBreakSuggested && !breakDismissed && (
        <Notice tone="warning" title={t("progress.break.suggestTitle")}>
          <p>
            {t("progress.break.suggestBody", { weeks: phaseWeeks })}{" "}
            {remainingWeeks === 0 ? t("progress.break.availableNow") : t("progress.break.nextIn", { weeks: remainingWeeks })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="md" onClick={startDietBreak}>{t("progress.break.start")}</Button>
            <Button variant="ghost" size="md" onClick={() => setBreakDismissed(true)}>{t("progress.break.notNow")}</Button>
          </div>
        </Notice>
      )}
      {!plan.onDietBreak && !plan.dietBreakSuggested && phaseWeeks > 0 && (
        <Notice tone="neutral">{t("progress.break.schedule", { weeks: remainingWeeks, phase: phaseWeeks })}</Notice>
      )}

      {plan.warnings.map((warning) => (
        <Notice key={warning} tone="neutral">{message(warning)}</Notice>
      ))}

      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("progress.adherence")}</h3>
          <span className="font-mono text-lg font-semibold text-accent tabular-nums">
            {adherence === null ? t("progress.notEnoughData") : number(Math.round(adherence) / 100, { style: "percent" })}
          </span>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-overlay">
          <div className={`h-full rounded-full transition-[width] ${adherenceTone}`} style={{ width: `${adherence ?? 0}%` }} />
        </div>
        <p className="mt-2 text-[13px] text-text-tertiary">{t("progress.adherenceHint")}</p>
      </div>

      {mismatch.mismatch && (
        <Notice tone="info" title={t("progress.mismatch.title")}>{mismatchText()}</Notice>
      )}
    </section>
  );
}

export function MeasurementForm({ profile, day, baseTarget }: { profile: Profile; day: string; baseTarget: number }) {
  const { t, number, day: formatDay } = useI18n();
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
  const longDate = (value: string) => formatDay(value, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const kg = (value: number) => number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function addMeasurement() {
    const parsedWeight = Number(weight);
    const parsedBodyFat = bodyFat ? Number(bodyFat) : undefined;
    setSuccess(null);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) { setError(t("measure.error.weight")); return; }
    if (parsedBodyFat !== undefined && (!Number.isFinite(parsedBodyFat) || parsedBodyFat <= 0 || parsedBodyFat > 70)) { setError(t("measure.error.bodyFat")); return; }
    if (isFutureMeasurementDate(date, todayISO())) { setError(t("measure.error.future")); return; }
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
      setWeight(""); setBodyFat(""); setError(null); setSuccess(t("measure.saved"));
    } catch {
      setError(t("measure.error.save"));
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
      setSuccess(t("measure.deleted"));
      setError(null);
    } catch {
      setError(t("measure.error.delete"));
    }
  }

  const sorted = [...measurements].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0];
  const oldestVisible = sorted[Math.min(sorted.length, 12) - 1];
  const visibleChange = latest && oldestVisible ? latest.weightKg - oldestVisible.weightKg : 0;

  return (
    <section className="space-y-4" aria-label={t("screen.checkin")}>
      <ActivityBalancePanel key={`${profile.id}:${day}`} profile={profile} day={day} baseTarget={baseTarget} />

      <div data-testid="measurement-section" className="scroll-mt-24 rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("measure.title")}</h2>
        <p className="mt-0.5 text-[13px] text-text-tertiary">{t("measure.subtitle")}</p>

        <div className="mt-4 space-y-4">
          <Input label={t("measure.date")} name="measurementDate" type="date" value={date} max={todayISO()} onChange={(event) => { setDate(event.target.value); setSuccess(null); }} />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t("measure.weight")}
              name="measurementWeight"
              type="text"
              inputMode="decimal"
              value={weight}
              onChange={(event) => { setWeight(sanitizeDecimalInput(event.target.value)); setSuccess(null); }}
              suffix="kg"
              placeholder={kg(profile.metrics.weightKg)}
            />
            <Input
              label={t("measure.bodyFat")}
              name="measurementBodyFat"
              type="text"
              inputMode="decimal"
              value={bodyFat}
              onChange={(event) => { setBodyFat(sanitizeDecimalInput(event.target.value)); setSuccess(null); }}
              suffix="%"
              placeholder={profile.metrics.bodyFatPercent === undefined ? t("settings.optional") : String(profile.metrics.bodyFatPercent)}
            />
          </div>
          <p className="text-[13px] text-text-tertiary">{t("measure.hint")}</p>
          <Button type="button" size="lg" className="w-full" onClick={addMeasurement}>{t("measure.save")}</Button>
          {error && <p role="alert" className="rounded-[var(--radius-md)] bg-danger/10 p-3 text-sm text-danger">{error}</p>}
          {success && <p role="status" className="rounded-[var(--radius-md)] bg-success/10 p-3 text-sm text-success">{success}</p>}
        </div>
      </div>

      <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("measure.history")}</h2>
            <p className="mt-0.5 text-[13px] text-text-tertiary">{t("measure.historyHint")}</p>
          </div>
          {sorted.length > 0 && (
            <p className="shrink-0 text-right">
              <span className={`block font-mono text-base font-semibold tabular-nums ${visibleChange < 0 ? "text-success" : visibleChange > 0 ? "text-warning" : "text-text-primary"}`}>
                {visibleChange > 0 ? "+" : ""}{kg(visibleChange)} kg
              </span>
              <span className="block text-xs text-text-tertiary">{t("measure.change")}</span>
            </p>
          )}
        </div>

        {sorted.length === 0 ? (
          <div className="mt-4 rounded-[var(--radius-lg)] border border-dashed border-border-strong px-5 py-8 text-center">
            <p className="text-[15px] font-semibold text-text-primary">{t("measure.emptyTitle")}</p>
            <p className="mt-1 text-[13px] text-text-tertiary">{t("measure.emptyBody")}</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-border overflow-hidden rounded-[var(--radius-lg)] border border-border">
            {sorted.slice(0, 12).map((measurement, index) => {
              const older = sorted[index + 1];
              const delta = older ? measurement.weightKg - older.weightKg : null;
              return (
                <li key={measurement.date} className={`flex items-center gap-3 py-2.5 pl-4 pr-1 ${index === 0 ? "bg-accent/[0.06]" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-text-tertiary">
                      {longDate(measurement.date)}
                      {index === 0 && <span className="ml-2 font-semibold text-accent">{t("measure.latest")}</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="font-mono text-lg font-semibold text-text-primary tabular-nums">{kg(measurement.weightKg)} kg</span>
                      {delta !== null && (
                        <span className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${weightDeltaTone(delta, profile.goal)}`}>
                          {delta > 0 ? "+" : ""}{kg(delta)}
                        </span>
                      )}
                      {measurement.bodyFatPercent !== undefined && (
                        <span className="font-mono text-[13px] text-warning tabular-nums">{t("measure.bodyFatValue", { percent: measurement.bodyFatPercent })}</span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMeasurementToDelete(measurement)}
                    aria-label={t("measure.delete", { date: longDate(measurement.date) })}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-text-tertiary outline-none active:bg-danger/15 active:text-danger focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <TrashIcon className="h-5 w-5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={measurementToDelete !== null}
        title={t("measure.deleteTitle")}
        description={measurementToDelete ? t("measure.deleteBody", { date: longDate(measurementToDelete.date) }) : ""}
        onConfirm={deleteMeasurement}
        onCancel={() => setMeasurementToDelete(null)}
      />
    </section>
  );
}
