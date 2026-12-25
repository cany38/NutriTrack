"use client";

import { useMemo, useRef, useState } from "react";
import type { ActivityLevel, Goal, Profile } from "@/lib/storage";
import { ACTIVITY_LABELS, tdee, upsertProfile, useEntries, useMeasurements } from "@/lib/storage";
import type { Aggressiveness } from "@/lib/tracking";
import { estimateTargetDate, getWeeklyRateKg } from "@/lib/tracking";
import { calculateAdaptivePlan, profileWithLatestMeasurement } from "@/lib/adaptive";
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

const goalOptions: Array<{ value: Goal; label: string; desc: string }> = [
  { value: "lose", label: "Lose weight", desc: "Steady fat loss" },
  { value: "maintain", label: "Maintain weight", desc: "Stay stable" },
  { value: "gain", label: "Gain muscle", desc: "Lean building" },
];

const aggrOptions: Array<{ value: Aggressiveness; label: string; desc: string }> = [
  { value: "light", label: "Light", desc: "Gentle and easy to stick to" },
  { value: "moderate", label: "Moderate", desc: "Balanced pace for most people" },
  { value: "aggressive", label: "Aggressive", desc: "Fast, needs strong consistency" },
  { value: "extreme", label: "Extreme", desc: "Strongest available deficit, requires caution" },
];

export function PlanPanel({ profile }: { profile: Profile }) {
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
      dailyIntakes: [...grouped.entries()].map(([day, calories]) => ({ day, calories })),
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
    if (!isFemale && tbf < 8) return "5 percent is athlete level and needs perfect consistency and high protein, most people stay above 8 to 10 percent for health";
    if (isFemale && tbf < 14) return "Very low body fat for most women, typical healthy range is 18 to 25 percent, below 14 is athlete level";
    return null;
  }, [targetBodyFat, profile.metrics.sex]);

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
  const targetDate = useMemo(() => {
    if (draftProfile.targetWeightKg === undefined || draftProfile.targetWeightKg === null) return null;
    const trend = measurements.length >= 2 ? plan.plannedWeeklyRateKg || weeklyRate : null;
    const baseCurrent = currentWeight;
    const dist = draftProfile.targetWeightKg - baseCurrent;
    if (Math.abs(dist) < 0.05) return "Already at target";
    const rate = goal === "maintain" ? null : trend && Math.abs(trend) > 0 ? trend : weeklyRate;
    if (!rate || rate === 0) return null;
    const est = estimateTargetDate(baseCurrent, draftProfile.targetWeightKg, goal === "lose" ? -rate : goal === "gain" ? rate : null, rate, today);
    return est;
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
      setError("Target weight must be a positive number");
      return;
    }
    if (tw !== undefined && goal === "lose" && tw >= currentWeight) {
      setError("A weight loss target must be below your current weight");
      return;
    }
    if (tw !== undefined && goal === "gain" && tw <= currentWeight) {
      setError("A weight gain target must be above your current weight");
      return;
    }
    if (tbf !== undefined && (tbf < 5 || tbf > 30)) {
      setError("Target body fat must be between 5 and 30");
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
      setError("Could not save locally. Storage may be full");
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
    <div className="space-y-5">
      <Card className="p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Plan</p>
        <h2 className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          How your plan works
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-text-tertiary">
          Choose a goal and a pace. Your calorie target and forecast update instantly. Maintenance breaks stay fixed every 8 weeks for 2 weeks, only the slope between breaks is revised when needed.
        </p>
      </Card>

      <Card className="overflow-hidden border-accent/15">
        <div className="bg-gradient-to-r from-accent/10 via-accent/5 to-transparent px-5 py-4 border-b border-accent/10">
          <h3 className="text-sm font-bold text-text-primary">Goal and pace</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">Pick what you want and how fast to get there. Changes preview below before you save.</p>
        </div>
        <div className="p-5 space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-secondary">Goal</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {goalOptions.map((o) => {
                const isActive = goal === o.value;
                const accent =
                  o.value === "lose" ? "border-accent bg-accent text-white" : o.value === "maintain" ? "border-success bg-success text-white" : "border-warning bg-warning text-white";
                const muted =
                  o.value === "lose" ? "border-border bg-surface-raised hover:border-accent/30" : o.value === "maintain" ? "border-border bg-surface-raised hover:border-success/30" : "border-border bg-surface-raised hover:border-warning/30";
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setGoal(o.value)}
                    className={`group relative overflow-hidden rounded-[var(--radius-md)] border-2 p-4 text-left transition-all ${isActive ? `${accent} shadow-md` : `${muted}`}`}
                  >
                    <div className={`flex h-9 w-9 items-center justify-center rounded-full ${isActive ? "bg-white/20" : o.value === "lose" ? "bg-accent/15 text-accent" : o.value === "maintain" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>
                      {o.value === "lose" ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 5.25l-7.5 7.5-7.5-7.5m15 6l-7.5 7.5-7.5-7.5" />
                        </svg>
                      ) : o.value === "maintain" ? (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 12h12M6 12l3-3m-3 3l3 3M18 12l-3-3m3 3l-3 3" />
                        </svg>
                      ) : (
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 18.75l7.5-7.5 7.5 7.5m-15-6l7.5-7.5 7.5 7.5" />
                        </svg>
                      )}
                    </div>
                    <span className={`mt-3 block text-sm font-bold ${isActive ? "text-white" : "text-text-primary"}`}>{o.label}</span>
                    <span className={`mt-1 block text-xs leading-relaxed ${isActive ? "text-white/80" : "text-text-tertiary"}`}>{o.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-secondary">Aggressiveness</p>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Light is gentle, moderate is balanced, aggressive is fast and demands strong consistency.</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {aggrOptions.map((o) => {
                const isActive = aggr === o.value;
                const dots = o.value === "light" ? 1 : o.value === "moderate" ? 2 : o.value === "aggressive" ? 3 : 4;
                const color = o.value === "light" ? "text-success" : o.value === "moderate" ? "text-warning" : o.value === "aggressive" ? "text-danger" : "text-[#7f1d1d]";
                const bgActive = o.value === "light" ? "border-success bg-success text-white" : o.value === "moderate" ? "border-warning bg-warning text-white" : o.value === "aggressive" ? "border-danger bg-danger text-white" : "border-[#7f1d1d] bg-[#7f1d1d] text-white";
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setAggr(o.value)}
                    className={`relative rounded-[var(--radius-md)] border-2 p-4 text-left transition-all ${isActive ? `${bgActive} shadow-md` : "border-border bg-surface-raised hover:border-border-strong"}`}
                  >
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4].map((i) => (
                        <span key={i} className={`h-2 w-5 rounded-full ${i <= dots ? (isActive ? "bg-white" : color === "text-success" ? "bg-success" : color === "text-warning" ? "bg-warning" : color === "text-[#7f1d1d]" ? "bg-[#7f1d1d]" : "bg-danger") : "bg-surface-overlay"}`} />
                      ))}
                    </div>
                    <span className={`mt-3 block text-sm font-bold ${isActive ? "text-white" : "text-text-primary"}`}>{o.label}</span>
                    <span className={`mt-1 block text-xs leading-relaxed ${isActive ? "text-white/80" : "text-text-tertiary"}`}>{o.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
            <Select label="Activity level" value={activityLevel} onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}>
              {(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((level) => (
                <option key={level} value={level}>
                  {ACTIVITY_LABELS[level]}
                </option>
              ))}
            </Select>
            <p className="mt-2 text-xs leading-relaxed text-text-tertiary">More training raises your daily burn and gives more room for food.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Input
                label="Target body fat"
                value={targetBodyFat}
                onChange={(e) => handleTargetBodyFatChange(e.target.value)}
                inputMode="numeric"
                suffix="%"
                placeholder="Optional"
              />
              {lowBfWarning && <p className="mt-1 text-xs text-warning">{lowBfWarning}</p>}
            </div>
            <div>
              <Input label="Target weight" value={targetWeight} onChange={(e) => setTargetWeight(e.target.value)} inputMode="decimal" suffix="kg" placeholder="Optional" />
              {suggestedWeight !== null && (
                <p className="mt-1 text-xs text-accent">Suggested weight: {suggestedWeight.toFixed(1)} kg</p>
              )}
            </div>
          </div>

          {error && <div role="alert" className="rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg p-3 text-xs font-medium text-danger">{error}</div>}
          {saved && <div role="status" className="rounded-[var(--radius-sm)] border border-success/20 bg-success/10 p-3 text-xs font-medium text-success">Plan saved</div>}

          <div className="flex gap-2">
            <Button onClick={handleSave} disabled={!hasUnsaved} size="sm" className={!hasUnsaved ? "opacity-40" : ""}>
              Save plan
            </Button>
            <Button variant="ghost" size="sm" onClick={handleReset} disabled={!hasUnsaved}>
              Reset
            </Button>
            {!hasUnsaved && <span className="self-center text-xs text-text-tertiary">No unsaved changes</span>}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Your numbers right now" description="Live preview from your current choice, before and after saving it is the same." />
        <div className="p-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-accent/20 bg-gradient-to-br from-accent-muted to-surface-raised p-4">
              <div className="absolute right-3 top-3 h-8 w-8 rounded-full bg-accent/15 flex items-center justify-center">
                <svg className="h-4 w-4 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 4.5l-1.5 4.5h3l-1.5 4.5m-6 3.75h12M6 19.5h12" />
                </svg>
              </div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-accent">Estimated TDEE</p>
              <p className="mt-2 font-mono text-2xl font-bold text-text-primary">{plan.estimatedTdee} <span className="text-sm font-medium text-text-tertiary">kcal</span></p>
              <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${plan.tdeeConfidence === "high" ? "bg-success/15 text-success" : plan.tdeeConfidence === "medium" ? "bg-warning/15 text-warning" : "bg-surface-overlay text-text-tertiary"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${plan.tdeeConfidence === "high" ? "bg-success" : plan.tdeeConfidence === "medium" ? "bg-warning" : "bg-text-tertiary"}`} />
                Confidence {plan.tdeeConfidence}
              </span>
            </div>
            <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-accent/30 bg-gradient-to-br from-accent to-accent-hover p-4 text-[#071019] lg:col-span-1">
              <div className="absolute right-3 top-3 h-8 w-8 rounded-full bg-white/20 flex items-center justify-center">
                <svg className="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-white/80">Calculated target</p>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight">{plan.targetCalories} <span className="text-sm font-semibold opacity-70">kcal</span></p>
              <p className="mt-1 text-xs font-medium opacity-80">For {goal} at {aggr} pace</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-tertiary">Weekly pace</p>
              <p className="mt-2 font-mono text-xl font-bold text-text-primary">
                {goal === "maintain" ? "0 kg per week" : `${plan.plannedWeeklyRateKg || weeklyRate} kg per week`}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-overlay">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(8, plan.ratePercentBodyWeight * 80))}%` }} />
                </div>
                <span className="font-mono text-xs font-semibold text-accent">{plan.ratePercentBodyWeight}%</span>
              </div>
              <p className="mt-1 text-xs text-text-tertiary">of body weight</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-tertiary">Macros</p>
              <div className="mt-3 flex items-baseline gap-1.5 font-mono text-sm font-bold">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--macro-protein)]" />P {personalizedProtein}g</span>
                <span className="text-text-quaternary">·</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--macro-carbs)]" />C {personalizedCarbs}g</span>
                <span className="text-text-quaternary">·</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--macro-fat)]" />F {personalizedFat}g</span>
              </div>
              <p className="mt-2 text-xs text-text-tertiary">Daily target split</p>
              <div className="mt-2 flex h-1.5 overflow-hidden rounded-full">
                <span className="bg-[var(--macro-protein)]" style={{ width: `${(personalizedProtein * 4 / plan.targetCalories) * 100}%` }} />
                <span className="bg-[var(--macro-carbs)]" style={{ width: `${(personalizedCarbs * 4 / plan.targetCalories) * 100}%` }} />
                <span className="bg-[var(--macro-fat)] flex-1" />
              </div>
            </div>
            <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised p-4">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-tertiary">Time to target</p>
              {targetDate ? (
                <>
                  <p className="mt-2 font-mono text-lg font-bold text-text-primary">{targetDate}</p>
                  <p className="text-xs font-medium text-text-secondary">From {currentWeight} kg today</p>
                  <div className="mt-3 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs font-bold text-[#071019]">{currentWeight}</span>
                    <span className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-accent to-accent/30" />
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-accent bg-surface text-xs font-bold text-accent">{draftProfile.targetWeightKg ?? "?"}</span>
                  </div>
                </>
              ) : (
                <p className="mt-3 text-sm text-text-tertiary">Set a target weight to see date</p>
              )}
            </div>
            <div
              className={`relative overflow-hidden rounded-[var(--radius-md)] border p-4 ${plan.muscleLossRisk === "low" ? "border-success/25 bg-gradient-to-br from-success/10 to-surface-raised" : plan.muscleLossRisk === "moderate" ? "border-warning/25 bg-gradient-to-br from-warning/10 to-surface-raised" : "border-danger/25 bg-gradient-to-br from-danger/10 to-surface-raised"}`}
            >
              <div className={`absolute right-3 top-3 h-8 w-8 rounded-full flex items-center justify-center ${plan.muscleLossRisk === "low" ? "bg-success/15" : plan.muscleLossRisk === "moderate" ? "bg-warning/15" : "bg-danger/15"}`}>
                <svg className={`h-4 w-4 ${plan.muscleLossRisk === "low" ? "text-success" : plan.muscleLossRisk === "moderate" ? "text-warning" : "text-danger"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75l3 3m0 0l3-3m-3 3v-7.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className={`text-xs font-medium uppercase tracking-[0.08em] ${plan.muscleLossRisk === "low" ? "text-success" : plan.muscleLossRisk === "moderate" ? "text-warning" : "text-danger"}`}>Muscle loss risk</p>
              <p className={`mt-2 text-lg font-bold capitalize ${plan.muscleLossRisk === "low" ? "text-success" : plan.muscleLossRisk === "moderate" ? "text-warning" : "text-danger"}`}>{plan.muscleLossRisk}</p>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">{plan.muscleLossRisk === "low" ? "Pace looks safe for muscle" : plan.muscleLossRisk === "moderate" ? "Keep protein high and lift" : "High risk, consider slower pace"}</p>
            </div>
          </div>
          {profile.targetCalories !== undefined && (
            <div role="status" className="rounded-[var(--radius-sm)] border border-warning/25 bg-warning/8 px-3 py-2 text-xs text-text-secondary">
              Your dashboard currently uses the manual target of {profile.targetCalories} kcal. Clear the manual target in Settings to use the calculated value above.
            </div>
          )}
          {plan.warnings.length > 0 && (
            <div className="space-y-2">
              {plan.warnings.map((w, i) => (
                <div key={i} className="rounded-[var(--radius-sm)] border border-warning/20 bg-warning/5 p-3 text-xs leading-relaxed text-text-secondary">
                  {w}
                </div>
              ))}
            </div>
          )}
          {plan.onDietBreak && <div className="rounded-[var(--radius-sm)] border border-success/20 bg-success/10 p-3 text-xs font-medium text-success">Diet break active. Eating at maintenance is intentional.</div>}
          {plan.dietBreakSuggested && plan.dietBreakReason && (
            <div className="rounded-[var(--radius-sm)] border border-warning/20 bg-warning/5 p-3 text-xs leading-relaxed text-text-secondary">
              Break suggestion: {plan.dietBreakReason}
            </div>
          )}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="relative overflow-hidden border-b border-border bg-gradient-to-r from-accent/12 via-accent/5 to-transparent px-5 py-5 sm:px-6">
          <div className="absolute right-5 top-1/2 hidden h-24 w-24 -translate-y-1/2 items-center justify-center rounded-full border border-accent/10 bg-accent/5 text-accent/20 sm:flex">
            <svg className="h-11 w-11" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.3} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A3.75 3.75 0 007.5 18h12.75M7.5 14.25l3.75-3.75 3 2.25 4.5-6" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 6.75h2.25V9" />
            </svg>
          </div>
          <div className="relative flex items-start gap-3 pr-0 sm:pr-28">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-accent/20 bg-accent/10 text-accent">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 19.5h15m-13.5-3v-3m4.5 3v-6m4.5 6v-9m4.5 9v-12" />
              </svg>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">Pace logic</p>
              <h2 className="mt-1 text-base font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Why this pace</h2>
              <p className="mt-1 text-xs leading-relaxed text-text-tertiary">How your weekly choice becomes a safe daily calorie target.</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          <div className="rounded-[var(--radius-md)] border border-accent/20 bg-gradient-to-br from-accent/10 via-surface-raised to-surface-raised p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-accent">Your calculation</p>
                <p className="mt-1 text-xs text-text-tertiary">About 7700 kcal represents one kg of body mass.</p>
              </div>
              <span className="rounded-full border border-border bg-surface/70 px-3 py-1 font-mono text-xs text-text-secondary">Safety cap {safetyCap}%</span>
            </div>

            <div className="mt-4 grid items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1.15fr]">
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface/75 p-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-text-tertiary">Weekly pace</p>
                <p className="mt-1 font-mono text-base font-bold text-text-primary">{goal === "maintain" ? "0" : displayedWeeklyRate} <span className="text-xs font-medium text-text-tertiary">kg</span></p>
              </div>
              <div className="hidden items-center text-text-quaternary lg:flex" aria-hidden="true">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M8 5l7 7-7 7" /></svg>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface/75 p-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-text-tertiary">Energy equivalent</p>
                <p className="mt-1 font-mono text-base font-bold text-text-primary">7700 <span className="text-xs font-medium text-text-tertiary">kcal</span></p>
              </div>
              <div className="hidden items-center text-text-quaternary lg:flex" aria-hidden="true">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M8 5l7 7-7 7" /></svg>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface/75 p-3">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-text-tertiary">Spread across</p>
                <p className="mt-1 font-mono text-base font-bold text-text-primary">7 <span className="text-xs font-medium text-text-tertiary">days</span></p>
              </div>
              <div className="hidden items-center text-accent lg:flex" aria-hidden="true">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8 5l7 7-7 7" /></svg>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-accent/25 bg-accent/12 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">Daily adjustment</p>
                <p className="mt-1 font-mono text-lg font-bold text-text-primary">{dailyAdjustment} <span className="text-xs font-medium text-text-secondary">kcal</span></p>
                <p className="mt-0.5 text-[11px] text-text-tertiary">{goal === "lose" ? "Below TDEE" : goal === "gain" ? "Above TDEE" : "At maintenance"}</p>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {[
              {
                title: "Safe by design",
                text: "Light, moderate, aggressive and extreme plans are capped at 15, 20, 30 and 40 percent. A low TDEE can lower the planned rate.",
                tone: "text-success bg-success/10 border-success/15",
                icon: <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75l2.25 2.25L15 9.75m6-3c-3.75 0-7.5-2.25-9-4.5-1.5 2.25-5.25 4.5-9 4.5 0 6.75 3.75 11.25 9 13.5 5.25-2.25 9-6.75 9-13.5z" />,
              },
              {
                title: "Adaptive over time",
                text: "Your starting estimate uses body metrics and activity. After 3 weigh ins over 14 days with food logs, measured TDEE begins to blend in.",
                tone: "text-accent bg-accent/10 border-accent/15",
                icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h3l2.25-6 4.5 12 2.25-6h4.5" />,
              },
              {
                title: "Planned maintenance",
                text: "After 8 weeks of deficit the plan schedules 2 weeks at maintenance. Weeks are counted from the day the phase started, so a patchy log never resets the clock.",
                tone: "text-warning bg-warning/10 border-warning/15",
                icon: <><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3.75 9h16.5" /><path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.25h13.5a1.5 1.5 0 011.5 1.5v12a1.5 1.5 0 01-1.5 1.5H5.25a1.5 1.5 0 01-1.5-1.5v-12a1.5 1.5 0 011.5-1.5z" /></>,
              },
              {
                title: "Revision signal",
                text: "Revision is offered when your actual weight differs from the forecast by more than 5 percent. Fixed breaks stay on the calendar while the slope is recalculated.",
                tone: "text-text-secondary bg-surface-overlay border-border",
                icon: <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 3.75h3.75V7.5M20 4a8.25 8.25 0 10.25 10.75M7.5 20.25H3.75V16.5" />,
              },
            ].map((item) => (
              <div key={item.title} className="rounded-[var(--radius-sm)] border border-border bg-surface-raised p-4">
                <div className="flex items-start gap-3">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-xs)] border ${item.tone}`}>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">{item.icon}</svg>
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

      <Card className="overflow-hidden">
        <div className="flex items-start gap-3 border-b border-border px-5 py-5 sm:px-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-success/20 bg-success/10 text-success">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18m6-15H9a3 3 0 100 6h6a3 3 0 110 6H6" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-success">Daily foundations</p>
            <h2 className="mt-1 text-base font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Nutrition guide</h2>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Simple rules for every goal, paired with your live macro targets.</p>
          </div>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid gap-3 lg:grid-cols-3">
            <article className="relative overflow-hidden rounded-[var(--radius-md)] border border-protein/25 bg-gradient-to-br from-protein/10 to-surface-raised p-5">
              <div className="absolute right-0 top-0 h-20 w-20 translate-x-7 -translate-y-7 rounded-full bg-protein/10" />
              <div className="relative">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-protein">Protein</p>
                  <span className="rounded-full bg-protein/10 px-2 py-1 font-mono text-[10px] text-protein">{leanMass ? `${(personalizedProtein / profile.metrics.weightKg).toFixed(2)} g per kg` : "Daily target"}</span>
                </div>
                <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-text-primary">{personalizedProtein}<span className="ml-1 text-base font-medium text-text-tertiary">g</span></p>
                <p className="text-xs font-medium text-text-secondary">per day</p>
                <div className="my-4 h-px bg-protein/15" />
                <p className="text-xs leading-relaxed text-text-secondary">Aim for 1.6 to 2.4 g per kg, toward the higher end while cutting. Spread it across 3 to 5 meals with 25 to 40 g each.</p>
                <p className="mt-3 text-[11px] leading-relaxed text-text-tertiary">Lean meat, fish, eggs, dairy, legumes and tofu are solid choices.</p>
              </div>
            </article>

            <article className="relative overflow-hidden rounded-[var(--radius-md)] border border-carbs/20 bg-gradient-to-br from-carbs/8 to-surface-raised p-5">
              <div className="absolute right-0 top-0 h-20 w-20 translate-x-7 -translate-y-7 rounded-full bg-carbs/8" />
              <div className="relative">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-carbs">Carbohydrates</p>
                <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-text-primary">{personalizedCarbs}<span className="ml-1 text-base font-medium text-text-tertiary">g</span></p>
                <p className="text-xs font-medium text-text-secondary">per day</p>
                <div className="my-4 h-px bg-carbs/12" />
                <p className="text-xs leading-relaxed text-text-secondary">Carbs fuel training and daily life. Keep whole grains, fruit, potatoes and rice at the center of your choices.</p>
                <p className="mt-3 text-[11px] leading-relaxed text-text-tertiary">Place more of your daily carbs around workouts when training is demanding.</p>
              </div>
            </article>

            <article className="relative overflow-hidden rounded-[var(--radius-md)] border border-fat/25 bg-gradient-to-br from-fat/10 to-surface-raised p-5">
              <div className="absolute right-0 top-0 h-20 w-20 translate-x-7 -translate-y-7 rounded-full bg-fat/10" />
              <div className="relative">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-fat">Fats</p>
                <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-text-primary">{personalizedFat}<span className="ml-1 text-base font-medium text-text-tertiary">g</span></p>
                <p className="text-xs font-medium text-text-secondary">per day</p>
                <div className="my-4 h-px bg-fat/15" />
                <p className="text-xs leading-relaxed text-text-secondary">Fats support hormones and satiety. Keep 0.6 to 1.0 g per kg and avoid very low fat intake for long periods.</p>
                <p className="mt-3 text-[11px] leading-relaxed text-text-tertiary">Favor olive oil, nuts, seeds and fatty fish.</p>
              </div>
            </article>
          </div>

          <div className="grid overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised lg:grid-cols-[0.9fr_1.1fr]">
            <div className="border-b border-border p-5 lg:border-b-0 lg:border-r">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-xs)] border border-accent/15 bg-accent/10 text-accent">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3.75c3 4.125 5.25 6.75 5.25 10.125a5.25 5.25 0 01-10.5 0C6.75 10.5 9 7.875 12 3.75z" /></svg>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">Daily habits</h3>
                  <p className="text-xs text-text-tertiary">The quiet work that makes the plan useful.</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="rounded-[var(--radius-xs)] bg-surface p-3 text-center"><p className="font-mono text-sm font-bold text-accent">25 to 35 g</p><p className="mt-0.5 text-[10px] text-text-tertiary">fiber</p></div>
                <div className="rounded-[var(--radius-xs)] bg-surface p-3 text-center"><p className="font-mono text-sm font-bold text-accent">2 to 3 L</p><p className="mt-0.5 text-[10px] text-text-tertiary">water</p></div>
                <div className="rounded-[var(--radius-xs)] bg-surface p-3 text-center"><p className="font-mono text-sm font-bold text-accent">2 to 4</p><p className="mt-0.5 text-[10px] text-text-tertiary">weigh ins</p></div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-text-secondary">Build each meal around protein, add fiber rich plants, keep added sugar modest and protect consistent sleep.</p>
            </div>

            <div className="p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-text-secondary">A simple example day</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {[
                  ["Breakfast", "Eggs and oats"],
                  ["Lunch", "Chicken, rice and greens"],
                  ["Snack", "Yogurt and fruit"],
                  ["Dinner", "Fish and potatoes"],
                ].map(([meal, food], index) => (
                  <div key={meal} className="flex items-center gap-3 rounded-[var(--radius-xs)] border border-border bg-surface p-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 font-mono text-[10px] font-bold text-accent">{index + 1}</span>
                    <div><p className="text-[11px] font-semibold text-text-primary">{meal}</p><p className="text-[11px] text-text-tertiary">{food}</p></div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-text-tertiary">Add cottage cheese in the evening when you need more protein.</p>
            </div>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-start gap-3 border-b border-border px-5 py-5 sm:px-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-warning/20 bg-warning/10 text-warning">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 3.75h6m-6 0v3l-3 3v8.25a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 18V9.75l-3-3v-3M6 12h12" />
            </svg>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-warning">Optional support</p>
            <h2 className="mt-1 text-base font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Supplements</h2>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Food comes first. Supplements can fill a specific gap, but they do not replace meals.</p>
          </div>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="rounded-[var(--radius-sm)] border border-success/20 bg-success/7 px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12.75l4 4L19 6.75" /></svg>
              </div>
              <div><p className="text-xs font-semibold text-success">Start with the gap, not the product</p><p className="mt-0.5 text-xs leading-relaxed text-text-secondary">Use supplements only when food, sunlight or routine does not reliably cover the need.</p></div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            {[
              {
                eyebrow: "Essentials",
                title: "Core for most people",
                tone: "text-success border-success/20 bg-success/8",
                items: [
                  `Whey or plant protein when food falls short of ${personalizedProtein} g`,
                  "Creatine monohydrate, 3 to 5 g daily",
                  "Vitamin D, 1000 to 2000 IU when sun is low",
                  "Omega 3 when oily fish is rare",
                ],
              },
              {
                eyebrow: "Personalize",
                title: "Match your goal",
                tone: "text-accent border-accent/20 bg-accent/8",
                items: [
                  "Lose: keep protein high, creatine can still help",
                  "Gain: pair protein and creatine with enough calories",
                  "Gain: place more carbs around training",
                  "Maintain: keep protein steady and cover food gaps",
                ],
              },
              {
                eyebrow: "Routine",
                title: "How to use them",
                tone: "text-warning border-warning/20 bg-warning/8",
                items: [
                  "Protein: one scoop, about 20 to 25 g, to close the gap",
                  "Creatine: take it daily, timing does not matter",
                  "Vitamin D and omega 3: take with a meal containing fat",
                  "Fiber: add only when plant intake is low",
                ],
              },
            ].map((group) => (
              <article key={group.title} className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-5">
                <div className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] ${group.tone}`}>{group.eyebrow}</div>
                <h3 className="mt-3 text-sm font-semibold text-text-primary">{group.title}</h3>
                <ul className="mt-4 space-y-3">
                  {group.items.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-xs leading-relaxed text-text-secondary">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="rounded-[var(--radius-sm)] border border-warning/25 bg-warning/7 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-xs)] bg-warning/12 text-warning">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8.25v4.5m0 3h.008M10.3 3.9L2.6 17.25A2.25 2.25 0 004.55 20.6h14.9a2.25 2.25 0 001.95-3.35L13.7 3.9a1.96 1.96 0 00-3.4 0z" /></svg>
              </div>
              <div>
                <p className="text-xs font-semibold text-warning">A quick safety note</p>
                <p className="mt-1 text-xs leading-relaxed text-text-secondary">More is not better. Avoid high dose blends and keep sodium and caffeine reasonable. If you use medication or have kidney, liver or heart history, talk with your clinician before starting creatine or high dose vitamin D.</p>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
