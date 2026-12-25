"use client";

import { useMemo, useRef, useState } from "react";
import type { ActivityLevel, Goal, Profile } from "@/lib/storage";
import { tdee, upsertProfile, useEntries, useMeasurements } from "@/lib/storage";
import type { Aggressiveness } from "@/lib/tracking";
import { estimateTargetDate, getWeeklyRateKg } from "@/lib/tracking";
import { calculateAdaptivePlan, profileWithLatestMeasurement } from "@/lib/adaptive";
import { useI18n } from "@/lib/i18n";
import { Button, Card, CardHeader, Input, Select } from "./ui";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function numberValue(value: number | undefined): string {
  return typeof value === "number" ? String(value) : "";
}

function parseOptional(value: string): number | undefined {
  const trimmed = value.trim().replace(",", ".");
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function computeSuggested(currentWeight: number, currentBodyFat: number | undefined, tbf: number | undefined): number | null {
  if (tbf === undefined || tbf < 5 || tbf > 30) return null;
  if (currentBodyFat === undefined || currentBodyFat <= 0 || currentBodyFat > 70) return null;
  const currentLean = currentWeight * (1 - currentBodyFat / 100);
  const targetLeanFraction = 1 - tbf / 100;
  const idealWeightNoMuscleLoss = currentLean / targetLeanFraction;
  const totalWeightLossNoLoss = currentWeight - idealWeightNoMuscleLoss;
  if (totalWeightLossNoLoss <= 0) {
    return Math.round(idealWeightNoMuscleLoss * 10) / 10;
  }
  const estimatedFatLoss = totalWeightLossNoLoss / (1 - 0.20 * targetLeanFraction);
  const estimatedWeightLoss = estimatedFatLoss / (1 - 0.20);
  const suggested = currentWeight - estimatedWeightLoss;
  if (!Number.isFinite(suggested) || suggested <= 0) return null;
  return Math.round(suggested * 10) / 10;
}

const GOALS: Goal[] = ["lose", "maintain", "gain"];
const AGGRESSIVENESS_OPTIONS: Aggressiveness[] = ["light", "moderate", "aggressive", "extreme"];
const ACTIVITY_LEVELS: ActivityLevel[] = ["sedentary", "light", "moderate", "active", "veryActive"];

type TargetDateState = { reached: true } | { reached: false; date: string } | null;

export function PlanPanel({ profile }: { profile: Profile }) {
  const { t, day, number, message } = useI18n();
  const measurements = useMeasurements(profile.id);
  const entries = useEntries(profile.id);
  const today = todayISO();

  const latest = measurements.length ? [...measurements].sort((a, b) => a.date.localeCompare(b.date)).at(-1)! : null;
  const currentWeight = latest ? latest.weightKg : profile.metrics.weightKg;
  const currentBodyFat = latest?.bodyFatPercent ?? profile.metrics.bodyFatPercent;
  const measuredProfile = useMemo(() => profileWithLatestMeasurement(profile, measurements), [profile, measurements]);

  const initialTargetWeight = numberValue(profile.targetWeightKg);
  const initialSuggested = initialTargetWeight === "" ? computeSuggested(currentWeight, currentBodyFat, profile.targetBodyFatPercent) : null;

  const [goal, setGoal] = useState<Goal>(profile.goal ?? "maintain");
  const [aggr, setAggr] = useState<Aggressiveness>(profile.dietAggressiveness ?? "moderate");
  const [targetWeight, setTargetWeight] = useState(initialSuggested === null ? initialTargetWeight : initialSuggested.toFixed(1));
  const [targetBodyFat, setTargetBodyFat] = useState(numberValue(profile.targetBodyFatPercent));
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(profile.metrics.activityLevel);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const prevSuggestedRef = useRef<number | null>(initialSuggested);

  const draftProfile: Profile = useMemo(() => {
    return {
      ...profile,
      metrics: { ...measuredProfile.metrics, activityLevel },
      goal,
      dietAggressiveness: aggr,
      targetWeightKg: parseOptional(targetWeight),
      targetBodyFatPercent: parseOptional(targetBodyFat),
    };
  }, [profile, measuredProfile, goal, aggr, targetWeight, targetBodyFat, activityLevel]);

  const hasUnsaved =
    (profile.goal ?? "maintain") !== goal ||
    (profile.dietAggressiveness ?? "moderate") !== aggr ||
    numberValue(profile.targetWeightKg) !== targetWeight ||
    numberValue(profile.targetBodyFatPercent) !== targetBodyFat ||
    profile.metrics.activityLevel !== activityLevel;

  const plan = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const e of entries) grouped.set(e.day, (grouped.get(e.day) ?? 0) + e.totalCalories);
    return calculateAdaptivePlan({
      profile: draftProfile,
      formulaTdee: tdee(draftProfile),
      measurements,
      dailyIntakes: [...grouped.entries()].map(([dayKey, calories]) => ({ day: dayKey, calories })),
      goal,
      aggressiveness: aggr,
      activeDietBreak: profile.dietBreak,
      today,
    });
  }, [draftProfile, entries, measurements, goal, aggr, profile.dietBreak, today]);

  const weeklyRate = getWeeklyRateKg(goal, aggr);
  const suggestedWeight = useMemo(
    () => computeSuggested(currentWeight, currentBodyFat, parseOptional(targetBodyFat)),
    [currentWeight, currentBodyFat, targetBodyFat]
  );

  const lowBfWarning = useMemo(() => {
    const tbf = parseOptional(targetBodyFat);
    if (tbf === undefined) return null;
    const isFemale = profile.metrics.sex === "female";
    if (!isFemale && tbf < 8) return t("plan.lowBfMale");
    if (isFemale && tbf < 14) return t("plan.lowBfFemale");
    return null;
  }, [targetBodyFat, profile.metrics.sex, t]);

  function applySuggestedWeight(nextSuggested: number | null, nextTargetWeight: string) {
    if (nextSuggested === null) return;
    if (nextTargetWeight.trim() === "") {
      setTargetWeight(nextSuggested.toFixed(1));
      prevSuggestedRef.current = nextSuggested;
      return;
    }
    const parsed = parseOptional(nextTargetWeight);
    if (prevSuggestedRef.current !== null && parsed !== undefined && Math.abs(parsed - prevSuggestedRef.current) < 0.15) {
      if (Math.abs(parsed - nextSuggested) >= 0.15) {
        setTargetWeight(nextSuggested.toFixed(1));
        prevSuggestedRef.current = nextSuggested;
      }
    }
  }

  function handleTargetBodyFatChange(raw: string) {
    const cleaned = raw.replace(/[^0-9]/g, "");
    let next = "";
    if (cleaned !== "") {
      let num = parseInt(cleaned, 10);
      if (!Number.isNaN(num)) {
        if (num > 30) num = 30;
        next = String(num);
      }
    }
    setTargetBodyFat(next);
    applySuggestedWeight(computeSuggested(currentWeight, currentBodyFat, parseOptional(next)), targetWeight);
  }

  const targetDate: TargetDateState = useMemo(() => {
    if (draftProfile.targetWeightKg === undefined || draftProfile.targetWeightKg === null) return null;
    const trend = measurements.length >= 2 ? plan.plannedWeeklyRateKg || weeklyRate : null;
    const baseCurrent = currentWeight;
    const dist = draftProfile.targetWeightKg - baseCurrent;
    if (Math.abs(dist) < 0.05) return { reached: true };
    const rate = goal === "maintain" ? null : trend && Math.abs(trend) > 0 ? trend : weeklyRate;
    if (!rate || rate === 0) return null;
    const est = estimateTargetDate(baseCurrent, draftProfile.targetWeightKg, goal === "lose" ? -rate : goal === "gain" ? rate : null, rate, today);
    return est ? { reached: false, date: est } : null;
  }, [draftProfile.targetWeightKg, currentWeight, measurements.length, plan.plannedWeeklyRateKg, weeklyRate, goal, today]);

  const personalizedProtein = plan.targetMacros.proteinG;
  const personalizedFat = plan.targetMacros.fatG;
  const personalizedCarbs = plan.targetMacros.carbsG;
  const leanMass = profile.metrics.bodyFatPercent ? profile.metrics.weightKg * (1 - profile.metrics.bodyFatPercent / 100) : null;
  const dailyAdjustment = Math.abs(plan.estimatedTdee - plan.targetCalories);
  const displayedWeeklyRate = Math.abs(plan.plannedWeeklyRateKg || weeklyRate);
  const safetyCap = aggr === "light" ? 15 : aggr === "moderate" ? 20 : aggr === "aggressive" ? 30 : 40;

  function handleSave() {
    setError(null);
    setSaved(false);
    const tw = parseOptional(targetWeight);
    const tbf = parseOptional(targetBodyFat);
    if (tw !== undefined && tw <= 0) {
      setError(t("plan.error.targetWeightPositive"));
      return;
    }
    if (tw !== undefined && goal === "lose" && tw >= currentWeight) {
      setError(t("plan.error.targetWeightBelow"));
      return;
    }
    if (tw !== undefined && goal === "gain" && tw <= currentWeight) {
      setError(t("plan.error.targetWeightAbove"));
      return;
    }
    if (tbf !== undefined && (tbf < 5 || tbf > 30)) {
      setError(t("plan.error.targetBodyFatRange"));
      return;
    }
    const next: Profile = {
      ...profile,
      metrics: { ...profile.metrics, activityLevel },
      goal,
      dietAggressiveness: aggr,
      targetWeightKg: tw,
      targetBodyFatPercent: tbf,
      forecastRevision: undefined,
      forecastRevisionDismissedDay: undefined,
    };
    try {
      upsertProfile(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError(t("plan.error.saveFailed"));
    }
  }

  function handleReset() {
    setGoal(profile.goal ?? "maintain");
    setAggr(profile.dietAggressiveness ?? "moderate");
    setTargetBodyFat(numberValue(profile.targetBodyFatPercent));
    setActivityLevel(profile.metrics.activityLevel);
    setError(null);
    const resetWeight = numberValue(profile.targetWeightKg);
    setTargetWeight(resetWeight);
    const suggested = computeSuggested(currentWeight, currentBodyFat, profile.targetBodyFatPercent);
    prevSuggestedRef.current = suggested;
    if (resetWeight === "" && suggested !== null) {
      setTargetWeight(suggested.toFixed(1));
    }
  }

  return (
    <div className="space-y-4">
      {/* Overview */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <h2 className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          {t("plan.title")}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-text-tertiary">
          {t("plan.intro")}
        </p>
      </Card>

      {/* Goal and Pace */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <CardHeader
          title={t("plan.section.goalAndPace")}
          description={t("plan.section.goalAndPaceDesc")}
        />
        <div className="space-y-5">
          {/* Goal selection: 3-column row (icon, name, desc) */}
          <div>
            <label className="text-xs font-semibold text-text-secondary">{t("plan.goal")}</label>
            <div className="mt-2 space-y-2">
              {GOALS.map((g) => {
                const isActive = goal === g;
                const accent =
                  g === "lose" ? "border-accent bg-accent/15 text-accent" : g === "maintain" ? "border-success bg-success/15 text-success" : "border-warning bg-warning/15 text-warning";
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGoal(g)}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-md)] border-2 px-3.5 py-2.5 text-left transition-colors ${
                      isActive ? `${accent} font-semibold` : "border-border bg-surface-raised hover:border-border-strong text-text-secondary"
                    }`}
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        isActive
                          ? g === "lose"
                            ? "bg-accent text-[#071019]"
                            : g === "maintain"
                              ? "bg-success text-white"
                              : "bg-warning text-white"
                          : "bg-surface-overlay text-text-tertiary"
                      }`}
                    >
                      {g === "lose" ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 5.25l-7.5 7.5-7.5-7.5m15 6l-7.5 7.5-7.5-7.5" />
                        </svg>
                      ) : g === "maintain" ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 12h12M6 12l3-3m-3 3l3 3M18 12l-3-3m3 3l-3 3" />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 18.75l7.5-7.5 7.5 7.5m-15-6l7.5-7.5 7.5 7.5" />
                        </svg>
                      )}
                    </div>
                    <span className="text-sm font-bold text-text-primary">{t(`plan.goal.${g}`)}</span>
                    <span className="ml-auto text-right text-xs text-text-tertiary">{t(`plan.goal.${g}.desc`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Aggressiveness selection: 2x2 grid */}
          <div>
            <label className="text-xs font-semibold text-text-secondary">{t("plan.aggressiveness")}</label>
            <p className="mt-1 text-xs text-text-tertiary">{t("plan.aggressivenessHint")}</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              {AGGRESSIVENESS_OPTIONS.map((a) => {
                const isActive = aggr === a;
                const dots = a === "light" ? 1 : a === "moderate" ? 2 : a === "aggressive" ? 3 : 4;
                const dotColor = a === "light" ? "bg-success" : a === "moderate" ? "bg-warning" : a === "aggressive" ? "bg-danger" : "bg-[#991b1b]";
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAggr(a)}
                    className={`flex min-h-12 flex-col justify-center rounded-[var(--radius-md)] border-2 p-3 text-left transition-colors ${
                      isActive ? "border-accent bg-accent/15" : "border-border bg-surface-raised hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4].map((i) => (
                        <span
                          key={i}
                          className={`h-1.5 w-3.5 rounded-full ${i <= dots ? dotColor : "bg-surface-overlay"}`}
                        />
                      ))}
                    </div>
                    <span className="mt-2 block text-sm font-bold text-text-primary">{t(`plan.aggr.${a}`)}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-text-tertiary">{t(`plan.aggr.${a}.desc`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Activity level */}
          <div>
            <Select
              label={t("plan.activityLevel")}
              value={activityLevel}
              onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
            >
              {ACTIVITY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`level.${level}.long`)}
                </option>
              ))}
            </Select>
            <p className="mt-1.5 text-xs text-text-tertiary">{t("plan.activityLevelHint")}</p>
          </div>

          {/* Target body fat and Target weight: 2 columns */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Input
                label={t("plan.targetBodyFat")}
                value={targetBodyFat}
                onChange={(e) => handleTargetBodyFatChange(e.target.value)}
                inputMode="numeric"
                suffix="%"
                placeholder={t("plan.optional")}
              />
              {lowBfWarning && <p className="mt-1 text-xs text-warning">{lowBfWarning}</p>}
            </div>
            <div>
              <Input
                label={t("plan.targetWeight")}
                value={targetWeight}
                onChange={(e) => setTargetWeight(e.target.value)}
                inputMode="decimal"
                suffix="kg"
                placeholder={t("plan.optional")}
              />
              {suggestedWeight !== null && (
                <p className="mt-1 text-xs text-accent">
                  {t("plan.suggestedWeight", { weight: suggestedWeight.toFixed(1) })}
                </p>
              )}
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-[var(--radius-md)] border border-danger/25 bg-danger-bg p-3 text-xs font-medium text-danger">
              {error}
            </div>
          )}
          {saved && (
            <div role="status" className="rounded-[var(--radius-md)] border border-success/25 bg-success/10 p-3 text-xs font-medium text-success">
              {t("plan.saved")}
            </div>
          )}

          {/* Save and Reset buttons full width */}
          <div className="space-y-2 pt-1">
            <Button onClick={handleSave} disabled={!hasUnsaved} size="lg" className="h-12 w-full rounded-full">
              {t("plan.save")}
            </Button>
            <Button variant="ghost" size="lg" onClick={handleReset} disabled={!hasUnsaved} className="h-12 w-full rounded-full">
              {t("plan.reset")}
            </Button>
            {!hasUnsaved && (
              <p className="text-center text-xs text-text-tertiary">{t("plan.noUnsavedChanges")}</p>
            )}
          </div>
        </div>
      </Card>

      {/* Your numbers right now: 2-column grid */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <CardHeader
          title={t("plan.numbers.title")}
          description={t("plan.numbers.desc")}
        />
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {/* TDEE */}
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium text-text-tertiary">{t("plan.tdee")}</p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
                {plan.estimatedTdee} <span className="text-xs font-medium text-text-tertiary">kcal</span>
              </p>
              <span
                className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
                  plan.tdeeConfidence === "high"
                    ? "bg-success/15 text-success"
                    : plan.tdeeConfidence === "medium"
                      ? "bg-warning/15 text-warning"
                      : "bg-surface-overlay text-text-tertiary"
                }`}
              >
                {t("plan.confidence", { level: t(`plan.confidence.${plan.tdeeConfidence}`) })}
              </span>
            </div>

            {/* Weekly pace */}
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium text-text-tertiary">{t("plan.weeklyPace")}</p>
              <p className="mt-2 font-mono text-xl font-bold tabular-nums text-text-primary">
                {goal === "maintain"
                  ? t("plan.maintainRate")
                  : t("plan.kgPerWeek", { rate: plan.plannedWeeklyRateKg || weeklyRate })}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-overlay">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${Math.min(100, Math.max(8, plan.ratePercentBodyWeight * 80))}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-accent">
                  {number(plan.ratePercentBodyWeight / 100, { style: "percent", maximumFractionDigits: 1 })}
                </span>
              </div>
              <p className="mt-1 text-xs text-text-tertiary">{t("plan.ofBodyWeight", { percent: plan.ratePercentBodyWeight })}</p>
            </div>

            {/* Calculated target (highlighted accent dolgu, 2 columns) */}
            <div className="col-span-2 rounded-[var(--radius-md)] border border-accent/40 bg-accent p-4 text-[#071019]">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#071019]/80">{t("plan.calculatedTarget")}</p>
              <p className="mt-2 font-mono text-3xl font-bold tabular-nums tracking-tight">
                {plan.targetCalories} <span className="text-sm font-semibold opacity-75">kcal</span>
              </p>
              <p className="mt-1 text-xs font-medium opacity-90">
                {t("plan.forGoalAtPace", {
                  goal: t(`plan.goal.${goal}`),
                  aggr: t(`plan.aggr.${aggr}`),
                })}
              </p>
            </div>

            {/* Macros: 2 columns */}
            <div className="col-span-2 rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium text-text-tertiary">{t("plan.macros")}</p>
              <div className="mt-3 flex items-baseline gap-2 font-mono text-sm font-bold tabular-nums">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--macro-protein)]" />
                  P {personalizedProtein}g
                </span>
                <span className="text-text-quaternary">,</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--macro-carbs)]" />
                  C {personalizedCarbs}g
                </span>
                <span className="text-text-quaternary">,</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--macro-fat)]" />
                  F {personalizedFat}g
                </span>
              </div>
              <p className="mt-2 text-xs text-text-tertiary">{t("plan.dailyTargetSplit")}</p>
              <div className="mt-2 flex h-2 overflow-hidden rounded-full">
                <span className="bg-[var(--macro-protein)]" style={{ width: `${(personalizedProtein * 4 / plan.targetCalories) * 100}%` }} />
                <span className="bg-[var(--macro-carbs)]" style={{ width: `${(personalizedCarbs * 4 / plan.targetCalories) * 100}%` }} />
                <span className="bg-[var(--macro-fat)] flex-1" />
              </div>
            </div>

            {/* Target Date: 2 columns */}
            <div className="col-span-2 rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium text-text-tertiary">{t("plan.timeToTarget")}</p>
              {targetDate ? (
                <>
                  <p className="mt-2 font-mono text-base font-bold tabular-nums text-text-primary">
                    {targetDate.reached
                      ? t("plan.alreadyAtTarget")
                      : day(targetDate.date, { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                  <p className="mt-1 text-xs text-text-secondary">{t("plan.fromToday", { weight: currentWeight })}</p>
                  <div className="mt-3 flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-xs font-bold text-[#071019]">
                      {currentWeight}
                    </span>
                    <span className="h-0.5 flex-1 rounded-full bg-accent/40" />
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-accent bg-surface text-xs font-bold text-accent">
                      {draftProfile.targetWeightKg ?? "?"}
                    </span>
                  </div>
                </>
              ) : (
                <p className="mt-2 text-xs text-text-tertiary">{t("plan.setTargetWeightToSeeDate")}</p>
              )}
            </div>

            {/* Muscle Loss Risk: 2 columns */}
            <div
              className={`col-span-2 rounded-[var(--radius-md)] border p-4 ${
                plan.muscleLossRisk === "low"
                  ? "border-success/25 bg-success/10"
                  : plan.muscleLossRisk === "moderate"
                    ? "border-warning/25 bg-warning/10"
                    : "border-danger/25 bg-danger/10"
              }`}
            >
              <p
                className={`text-xs font-medium ${
                  plan.muscleLossRisk === "low"
                    ? "text-success"
                    : plan.muscleLossRisk === "moderate"
                      ? "text-warning"
                      : "text-danger"
                }`}
              >
                {t("plan.muscleLossRisk")}
              </p>
              <p
                className={`mt-1 text-base font-bold capitalize ${
                  plan.muscleLossRisk === "low"
                    ? "text-success"
                    : plan.muscleLossRisk === "moderate"
                      ? "text-warning"
                      : "text-danger"
                }`}
              >
                {t(`plan.muscleLossRisk.${plan.muscleLossRisk}`)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                {plan.muscleLossRisk === "low"
                  ? t("plan.muscleRiskSafe")
                  : plan.muscleLossRisk === "moderate"
                    ? t("plan.muscleRiskModerate")
                    : t("plan.muscleRiskElevated")}
              </p>
            </div>
          </div>

          {profile.targetCalories !== undefined && (
            <div role="status" className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-3 text-xs leading-relaxed text-text-secondary">
              {t("plan.manualTargetNotice", { kcal: profile.targetCalories })}
            </div>
          )}

          {plan.warnings.length > 0 && (
            <div className="space-y-2">
              {plan.warnings.map((w, i) => (
                <div key={i} className="rounded-[var(--radius-md)] border border-warning/20 bg-warning/5 p-3 text-xs leading-relaxed text-text-secondary">
                  {message(w)}
                </div>
              ))}
            </div>
          )}

          {plan.onDietBreak && (
            <div className="rounded-[var(--radius-md)] border border-success/20 bg-success/10 p-3 text-xs font-medium text-success">
              {t("plan.dietBreakActive")}
            </div>
          )}

          {plan.dietBreakSuggested && plan.dietBreakReason && (
            <div className="rounded-[var(--radius-md)] border border-warning/20 bg-warning/5 p-3 text-xs leading-relaxed text-text-secondary">
              {t("plan.breakSuggestion", { reason: message(plan.dietBreakReason) })}
            </div>
          )}
        </div>
      </Card>

      {/* Why this pace: 2x2 grid calculation chain, 4 info cards stacked */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <CardHeader
          title={t("plan.whyPace.title")}
          description={t("plan.whyPace.desc")}
        />
        <div className="space-y-5">
          {/* Calculation chain 2x2 grid */}
          <div className="rounded-[var(--radius-md)] border border-accent/20 bg-surface-raised p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-accent">{t("plan.yourCalculation")}</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("plan.calculationFormula")}</p>
              </div>
              <span className="rounded-full border border-border bg-surface px-2.5 py-1 font-mono text-xs tabular-nums text-text-secondary">
                {t("plan.safetyCap", { cap: safetyCap })}
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3">
                <p className="text-xs font-medium text-text-tertiary">{t("plan.weeklyPace")}</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-text-primary">
                  {goal === "maintain" ? "0" : displayedWeeklyRate} <span className="text-xs font-normal text-text-tertiary">kg</span>
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3">
                <p className="text-xs font-medium text-text-tertiary">{t("plan.energyEquivalent")}</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-text-primary">
                  7700 <span className="text-xs font-normal text-text-tertiary">kcal</span>
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3">
                <p className="text-xs font-medium text-text-tertiary">{t("plan.spreadAcross")}</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-text-primary">
                  {t("plan.daysCount", { days: 7 })}
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-accent/30 bg-accent/15 p-3">
                <p className="text-xs font-semibold text-accent">{t("plan.dailyAdjustment")}</p>
                <p className="mt-1 font-mono text-base font-bold tabular-nums text-text-primary">
                  {dailyAdjustment} <span className="text-xs font-normal text-text-secondary">kcal</span>
                </p>
                <p className="mt-0.5 text-xs text-text-tertiary">
                  {goal === "lose" ? t("plan.belowTdee") : goal === "gain" ? t("plan.aboveTdee") : t("plan.atMaintenance")}
                </p>
              </div>
            </div>
          </div>

          {/* 4 info cards stacked vertically */}
          <div className="space-y-3">
            {[
              {
                title: t("plan.card.safe.title"),
                text: t("plan.card.safe.desc"),
                tone: "text-success bg-success/10 border-success/20",
                icon: (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75l2.25 2.25L15 9.75m6-3c-3.75 0-7.5-2.25-9-4.5-1.5 2.25-5.25 4.5-9 4.5 0 6.75 3.75 11.25 9 13.5 5.25-2.25 9-6.75 9-13.5z" />
                ),
              },
              {
                title: t("plan.card.adaptive.title"),
                text: t("plan.card.adaptive.desc"),
                tone: "text-accent bg-accent/10 border-accent/20",
                icon: (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h3l2.25-6 4.5 12 2.25-6h4.5" />
                ),
              },
              {
                title: t("plan.card.maintenance.title"),
                text: t("plan.card.maintenance.desc"),
                tone: "text-warning bg-warning/10 border-warning/20",
                icon: (
                  <>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3.75 9h16.5" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.25h13.5a1.5 1.5 0 011.5 1.5v12a1.5 1.5 0 01-1.5 1.5H5.25a1.5 1.5 0 01-1.5-1.5v-12a1.5 1.5 0 011.5-1.5z" />
                  </>
                ),
              },
              {
                title: t("plan.card.revision.title"),
                text: t("plan.card.revision.desc"),
                tone: "text-text-secondary bg-surface-overlay border-border",
                icon: (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 3.75h3.75V7.5M20 4a8.25 8.25 0 10.25 10.75M7.5 20.25H3.75V16.5" />
                ),
              },
            ].map((item) => (
              <div key={item.title} className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
                <div className="flex items-start gap-3">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-xs)] border ${item.tone}`}>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                      {item.icon}
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-text-primary">{item.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-text-secondary">{item.text}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Nutrition guide: protein, carbs, fats stacked vertically */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <CardHeader
          title={t("plan.guide.title")}
          description={t("plan.guide.desc")}
        />
        <div className="space-y-4">
          {/* Protein */}
          <article className="rounded-[var(--radius-md)] border border-protein/25 bg-surface-raised p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-protein">{t("plan.protein")}</p>
              <span className="rounded-full bg-protein/10 px-2.5 py-0.5 font-mono text-xs tabular-nums text-protein">
                {leanMass ? t("plan.proteinRate", { rate: (personalizedProtein / profile.metrics.weightKg).toFixed(2) }) : t("plan.dailyTarget")}
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold tabular-nums tracking-tight text-text-primary">
              {personalizedProtein} <span className="text-sm font-medium text-text-tertiary">g</span>
            </p>
            <p className="text-xs text-text-secondary">{t("plan.perDay")}</p>
            <div className="my-3 h-px bg-protein/15" />
            <p className="text-xs leading-relaxed text-text-secondary">{t("plan.proteinDesc")}</p>
            <p className="mt-2 text-xs leading-relaxed text-text-tertiary">{t("plan.proteinFoods")}</p>
          </article>

          {/* Carbohydrates */}
          <article className="rounded-[var(--radius-md)] border border-carbs/25 bg-surface-raised p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-carbs">{t("plan.carbs")}</p>
            <p className="mt-3 font-mono text-3xl font-bold tabular-nums tracking-tight text-text-primary">
              {personalizedCarbs} <span className="text-sm font-medium text-text-tertiary">g</span>
            </p>
            <p className="text-xs text-text-secondary">{t("plan.perDay")}</p>
            <div className="my-3 h-px bg-carbs/15" />
            <p className="text-xs leading-relaxed text-text-secondary">{t("plan.carbsDesc")}</p>
            <p className="mt-2 text-xs leading-relaxed text-text-tertiary">{t("plan.carbsTiming")}</p>
          </article>

          {/* Fats */}
          <article className="rounded-[var(--radius-md)] border border-fat/25 bg-surface-raised p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-fat">{t("plan.fats")}</p>
            <p className="mt-3 font-mono text-3xl font-bold tabular-nums tracking-tight text-text-primary">
              {personalizedFat} <span className="text-sm font-medium text-text-tertiary">g</span>
            </p>
            <p className="text-xs text-text-secondary">{t("plan.perDay")}</p>
            <div className="my-3 h-px bg-fat/15" />
            <p className="text-xs leading-relaxed text-text-secondary">{t("plan.fatsDesc")}</p>
            <p className="mt-2 text-xs leading-relaxed text-text-tertiary">{t("plan.fatsFoods")}</p>
          </article>

          {/* Daily habits */}
          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
            <h3 className="text-sm font-semibold text-text-primary">{t("plan.habits.title")}</h3>
            <p className="mt-0.5 text-xs text-text-tertiary">{t("plan.habits.desc")}</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[var(--radius-xs)] bg-surface p-2.5 text-center">
                <p className="font-mono text-xs font-bold tabular-nums text-accent">{t('plan.fiberAmount')}</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("plan.fiber")}</p>
              </div>
              <div className="rounded-[var(--radius-xs)] bg-surface p-2.5 text-center">
                <p className="font-mono text-xs font-bold tabular-nums text-accent">{t('plan.waterAmount')}</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("plan.water")}</p>
              </div>
              <div className="rounded-[var(--radius-xs)] bg-surface p-2.5 text-center">
                <p className="font-mono text-xs font-bold tabular-nums text-accent">{t('plan.weighInsAmount')}</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("plan.weighIns")}</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-text-secondary">{t("plan.habitsSummary")}</p>
          </div>

          {/* Example Day */}
          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
            <h3 className="text-sm font-semibold text-text-primary">{t("plan.exampleDay.title")}</h3>
            <div className="mt-3 space-y-2">
              {[
                { meal: t("plan.meal.breakfast"), food: t("plan.meal.breakfastFood") },
                { meal: t("plan.meal.lunch"), food: t("plan.meal.lunchFood") },
                { meal: t("plan.meal.snack"), food: t("plan.meal.snackFood") },
                { meal: t("plan.meal.dinner"), food: t("plan.meal.dinnerFood") },
              ].map((item, index) => (
                <div key={item.meal} className="flex items-center gap-3 rounded-[var(--radius-xs)] border border-border bg-surface p-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-xs font-bold tabular-nums text-accent">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-text-primary">{item.meal}</p>
                    <p className="text-xs text-text-tertiary">{item.food}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-text-tertiary">{t("plan.exampleDayTip")}</p>
          </div>
        </div>
      </Card>

      {/* Supplements */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <CardHeader
          title={t("plan.supplements.title")}
          description={t("plan.supplements.desc")}
        />
        <div className="space-y-4">
          <div className="rounded-[var(--radius-md)] border border-success/20 bg-success/8 p-3.5">
            <h3 className="text-xs font-semibold text-success">{t("plan.gapFirst.title")}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{t("plan.gapFirst.desc")}</p>
          </div>

          {/* 3 cards stacked vertically */}
          <div className="space-y-3">
            {[
              {
                title: t("plan.coreSupplements.title"),
                tone: "border-success/20 bg-surface-raised",
                items: [
                  t("plan.coreSupplements.item1", { protein: personalizedProtein }),
                  t("plan.coreSupplements.item2"),
                  t("plan.coreSupplements.item3"),
                  t("plan.coreSupplements.item4"),
                ],
              },
              {
                title: t("plan.matchGoal.title"),
                tone: "border-accent/20 bg-surface-raised",
                items: [
                  t("plan.matchGoal.item1"),
                  t("plan.matchGoal.item2"),
                  t("plan.matchGoal.item3"),
                  t("plan.matchGoal.item4"),
                ],
              },
              {
                title: t("plan.howToUse.title"),
                tone: "border-warning/20 bg-surface-raised",
                items: [
                  t("plan.howToUse.item1"),
                  t("plan.howToUse.item2"),
                  t("plan.howToUse.item3"),
                  t("plan.howToUse.item4"),
                ],
              },
            ].map((group) => (
              <article key={group.title} className={`rounded-[var(--radius-md)] border p-4 ${group.tone}`}>
                <h3 className="text-sm font-semibold text-text-primary">{group.title}</h3>
                <ul className="mt-3 space-y-2">
                  {group.items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs leading-relaxed text-text-secondary">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-3.5">
            <p className="text-xs font-semibold text-warning">{t("plan.safetyNote.title")}</p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">{t("plan.safetyNote.desc")}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
