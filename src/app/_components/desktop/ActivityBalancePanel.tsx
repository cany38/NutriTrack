"use client";

import { useMemo, useState } from "react";
import {
  addDays,
  activityBalanceTargetDay,
  activityPlanForLevel,
  averageTotalCaffeineMg,
  calculateActivityBalance,
  describeActivityBalance,
  estimateCaffeineEffectKcal,
  estimateEquivalentSteps,
  foodCaffeineMgForDay,
  getActivityCarryoverForDay,
  getAllActivityCarryovers,
  isScheduledWorkoutDay,
  normalizeActivityCarryovers,
  stepTargetAfterBalance,
  WORKOUT_DAY_LIMITS,
} from "@/lib/activity";
import type { ActivityBalanceBreakdown } from "@/lib/activity";
import type { ActivityCarryover, ActivityCheckIn, ActivityPlan, Profile, WorkoutStatus } from "@/lib/storage";
import {
  bmr,
  listProfiles,
  upsertActivityCheckIn,
  upsertProfile,
  useActivityCheckIns,
  useEntries,
} from "@/lib/storage";
import { sanitizeDecimalInput } from "@/lib/format";
import { getAllFoodCarryovers, getFoodCarryoverForDay, PENALTY_FLOOR_KCAL } from "@/lib/tracking";
import { Button, Input, Select } from "./ui";

const WEEK_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

function todayISO(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function compactNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDayDetail(dayISO: string): string {
  const d = new Date(`${dayISO}T12:00:00.000Z`);
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
}

function formatDayShort(dayISO: string): string {
  const d = new Date(`${dayISO}T12:00:00.000Z`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Remaining calorie deficit for a given day: target minus logged food, floored at 0. */
function ActivityIcon({ kind }: { kind: "steps" | "workout" | "caffeine" | "balance" }) {
  const paths = {
    steps: <><path d="M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" /><path d="M15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" /></>,
    workout: <><path d="M6.5 9.5v5M17.5 9.5v5M3.5 11v2M20.5 11v2M6.5 12h11" /><path d="M9 6.5c.8-1.5 1.8-2.3 3-2.3s2.2.8 3 2.3" /></>,
    caffeine: <><path d="M5 7.5h11v6.2a4.8 4.8 0 01-4.8 4.8H9.8A4.8 4.8 0 015 13.7V7.5z" /><path d="M16 9h1.5a2.5 2.5 0 010 5H16M8 4.5c0-1 1-1 1-2M12 4.5c0-1 1-1 1-2" /></>,
    balance: <><path d="M12 3.5v17M5 7h14M7.5 7l-3 6h6l-3-6zM16.5 7l-3 6h6l-3-6z" /></>,
  };
  return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
}

function signedKcal(value: number): string {
  return `${value > 0 ? "+" : ""}${compactNumber(Math.round(value))} kcal`;
}

function BreakdownRow({ kind, label, detail, formula, kcal }: {
  kind: "steps" | "workout";
  label: string;
  detail: string;
  formula: string;
  kcal: number;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <span className="flex min-w-0 items-start gap-2.5">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] ${kcal >= 0 ? "bg-success/12 text-success" : "bg-warning/12 text-warning"}`}>
          <ActivityIcon kind={kind} />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-text-primary">{label}</span>
          <span className="block text-[11px] leading-snug text-text-tertiary">{detail}</span>
          <span className="block font-mono text-[10px] leading-snug text-text-tertiary/80">{formula}</span>
        </span>
      </span>
      <span className={`shrink-0 font-mono text-sm font-bold ${kcal >= 0 ? "text-success" : "text-warning"}`}>{signedKcal(kcal)}</span>
    </li>
  );
}

/** Itemises the balance so the number in the header is never an unexplained total. */
function BalanceBreakdown({ breakdown, weightKg, targetDayLabel }: {
  breakdown: ActivityBalanceBreakdown;
  weightKg: number;
  targetDayLabel: string;
}) {
  const steps = breakdown.steps;
  const workout = breakdown.workout;
  const stepDetail = !steps
    ? ""
    : steps.difference < 0
      ? `${compactNumber(steps.logged)} of ${compactNumber(steps.goal)} steps · ${compactNumber(Math.abs(steps.difference))} short`
      : steps.difference > 0
        ? `${compactNumber(steps.logged)} of ${compactNumber(steps.goal)} steps · ${compactNumber(steps.difference)} extra`
        : `${compactNumber(steps.logged)} steps · target met exactly`;
  return (
    <div className="mt-4 rounded-[var(--radius-md)] border border-border bg-surface-raised/70 p-3.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">Where this comes from</p>
      <ul className="mt-1 divide-y divide-border/60">
        {steps && (
          <BreakdownRow
            kind="steps"
            label="Steps"
            detail={stepDetail}
            formula={`${compactNumber(Math.abs(steps.difference))} steps × ${steps.kcalPerStep.toFixed(3)} kcal/step (${Math.round(weightKg)} kg)`}
            kcal={steps.kcal}
          />
        )}
        {workout && (
          <BreakdownRow
            kind="workout"
            label="Missed workout"
            detail={`${workout.minutes} min ${workout.intensity} session skipped`}
            formula={`(MET ${workout.met} − 1) × 3.5 × ${Math.round(weightKg)} kg ÷ 200 × ${workout.minutes} min`}
            kcal={workout.kcal}
          />
        )}
        {!steps && !workout && (
          <li className="py-2 text-[11px] text-text-tertiary">No step or workout gap on this day.</li>
        )}
      </ul>
      <div className="mt-2 space-y-1 border-t border-border pt-2 text-[11px]">
        <p className="flex items-center justify-between gap-3">
          <span className="text-text-secondary">Raw total</span>
          <span className="font-mono font-semibold text-text-primary">{signedKcal(breakdown.rawKcal)}</span>
        </p>
        <p className="flex items-center justify-between gap-3">
          <span className="font-semibold text-text-primary">Transfers to {targetDayLabel}</span>
          <span className={`font-mono font-bold ${breakdown.rawKcal >= 0 ? "text-success" : "text-warning"}`}>{signedKcal(breakdown.rawKcal)}</span>
        </p>
      </div>
    </div>
  );
}

export default function ActivityBalancePanel({ profile, day, baseTarget }: { profile: Profile; day: string; baseTarget: number }) {
  const checkIns = useActivityCheckIns(profile.id);
  const existing = checkIns.find((item) => item.day === day);
  const workoutLimits = WORKOUT_DAY_LIMITS[profile.metrics.activityLevel];
  const basePlan = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);
  const carriedSteps = profile.activityStepCarryover?.forDay === day
    ? profile.activityStepCarryover.adjustmentSteps
    : 0;
  const dailyPlan = { ...basePlan, stepGoal: Math.max(0, basePlan.stepGoal + carriedSteps) };
  const [steps, setSteps] = useState(existing?.steps === undefined ? "" : String(existing.steps));
  const entries = useEntries(profile.id);
  const [caffeineMg, setCaffeineMg] = useState(String(existing?.caffeineMg ?? 0));
  const [lastCaffeineTime, setLastCaffeineTime] = useState(existing?.lastCaffeineTime ?? "");
  const [workoutStatus, setWorkoutStatus] = useState<WorkoutStatus | undefined>(existing?.workoutStatus);
  const [routine, setRoutine] = useState<ActivityPlan>(basePlan);
  const [message, setMessage] = useState<string | null>(null);
  const [routineMessage, setRoutineMessage] = useState<string | null>(null);

  const scheduledWorkout = isScheduledWorkoutDay(day, basePlan);
  const parsedSteps = steps === "" ? undefined : Number(steps);
  const parsedCaffeine = Number(caffeineMg) || 0;
  // Meals carry their own caffeine estimate. It is derived from the entries on every
  // render instead of being written into the check in, so deleting a meal removes its
  // caffeine again and no manual edit can overwrite it.
  const foodCaffeine = useMemo(() => foodCaffeineMgForDay(entries, day), [entries, day]);
  const totalCaffeine = parsedCaffeine + foodCaffeine;
  const caffeineMeals = useMemo(
    () => entries.filter((entry) => entry.day === day && (entry.totalCaffeineMg ?? 0) > 0),
    [entries, day],
  );
  const previewCheckIn: ActivityCheckIn = {
    profileId: profile.id,
    day,
    steps: parsedSteps,
    workoutStatus: scheduledWorkout ? workoutStatus : undefined,
    caffeineMg: parsedCaffeine,
    lastCaffeineTime: lastCaffeineTime || undefined,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  };
  const historyWithPreview = [...checkIns.filter((item) => item.day !== day), previewCheckIn];
  const caffeineAverage = averageTotalCaffeineMg(historyWithPreview, entries, day);
  const caffeineEffect = estimateCaffeineEffectKcal({
    caffeineMg: totalCaffeine,
    bmrKcal: bmr(profile),
    averageDailyMg: caffeineAverage,
  });
  const previewBalance = calculateActivityBalance({
    checkIn: previewCheckIn,
    plan: dailyPlan,
    weightKg: profile.metrics.weightKg,
  });
  const savedBalance = existing
    ? calculateActivityBalance({ checkIn: existing, plan: dailyPlan, weightKg: profile.metrics.weightKg })
    : null;
  const savedEffective = savedBalance ? savedBalance.adjustmentKcal : 0;
  const savedBreakdown = savedBalance
    ? describeActivityBalance({
        balance: savedBalance,
        steps: existing?.steps,
        plan: dailyPlan,
        weightKg: profile.metrics.weightKg,
      })
    : null;
  const previewEffective = previewBalance.adjustmentKcal;
  const stepProgress = parsedSteps === undefined
    ? null
    : dailyPlan.stepGoal <= 0
      ? 100
      : Math.min(100, Math.round(parsedSteps / dailyPlan.stepGoal * 100));
  const currentDay = todayISO();
  const futureDay = day > currentDay;
  const pastDay = day < currentDay;
  const balanceTargetDay = activityBalanceTargetDay(day, currentDay);
  const savedEquivalentSteps = savedBalance
    ? estimateEquivalentSteps(savedEffective, profile.metrics.weightKg)
    : 0;
  const tomorrowStepAdjustment = savedEffective > 0
    ? -Math.min(savedEquivalentSteps, basePlan.stepGoal)
    : savedEffective < 0
      ? savedEquivalentSteps
      : 0;
  const tomorrowStepTarget = stepTargetAfterBalance(basePlan.stepGoal, tomorrowStepAdjustment);
  const routineDaysValid = routine.workoutDays.length >= workoutLimits.min && routine.workoutDays.length <= workoutLimits.max;
  const routineChanged = routine.stepGoal !== basePlan.stepGoal ||
    routine.workoutMinutes !== basePlan.workoutMinutes ||
    routine.workoutIntensity !== basePlan.workoutIntensity ||
    routine.workoutDays.join(",") !== basePlan.workoutDays.join(",");

  const recentStats = useMemo(() => {
    const start = addDays(day, -13);
    const recent = checkIns.filter((item) => item.day >= start && item.day <= day);
    const withSteps = recent.filter((item) => item.steps !== undefined);
    const averageSteps = withSteps.length > 0
      ? Math.round(withSteps.reduce((sum, item) => sum + (item.steps ?? 0), 0) / withSteps.length)
      : 0;
    const completed = recent.filter((item) => item.workoutStatus === "done").length;
    return { averageSteps, completed };
  }, [checkIns, day]);

  function toggleWorkoutDay(value: number) {
    setRoutineMessage(null);
    setRoutine((current) => {
      if (current.workoutDays.includes(value)) {
        return { ...current, workoutDays: current.workoutDays.filter((item) => item !== value) };
      }
      if (current.workoutDays.length >= workoutLimits.max) {
        setRoutineMessage(`Your activity level supports up to ${workoutLimits.max} planned workout days.`);
        return current;
      }
      return { ...current, workoutDays: [...current.workoutDays, value].sort() };
    });
  }

  function saveRoutine() {
    if (routine.workoutDays.length < workoutLimits.min || routine.workoutDays.length > workoutLimits.max) {
      setRoutineMessage(`Routine was not saved. Choose ${workoutLimits.min} to ${workoutLimits.max} workout days for your activity level.`);
      return;
    }
    if (!Number.isInteger(routine.stepGoal) || routine.stepGoal < 1000 || routine.stepGoal > 50000) {
      setRoutineMessage("Step goal must be between 1,000 and 50,000.");
      return;
    }
    if (!Number.isInteger(routine.workoutMinutes) || routine.workoutMinutes < 10 || routine.workoutMinutes > 240) {
      setRoutineMessage("Workout length must be between 10 and 240 minutes.");
      return;
    }
    upsertProfile({ ...profile, activityPlan: { ...routine, stepGoalCustomized: true } });
    setRoutineMessage("Routine saved.");
  }

  function updateRoutine(values: Partial<ActivityPlan>) {
    setRoutine((current) => ({ ...current, ...values }));
    setRoutineMessage(null);
  }

  function saveToday() {
    if (futureDay) {
      setMessage("Activity cannot be saved for a future day.");
      return;
    }
    if (parsedSteps !== undefined && (!Number.isInteger(parsedSteps) || parsedSteps < 0 || parsedSteps > 100000)) {
      setMessage("Steps must be a whole number between 0 and 100,000.");
      return;
    }
    if (!Number.isFinite(parsedCaffeine) || parsedCaffeine < 0 || parsedCaffeine > 1000) {
      setMessage("Caffeine must be between 0 and 1,000 mg.");
      return;
    }
    upsertActivityCheckIn({
      ...previewCheckIn,
      caffeineMg: Math.round(parsedCaffeine),
      balanceChoice: undefined,
      updatedAt: new Date().toISOString(),
    });
    const freshForClear = listProfiles().find((item) => item.id === profile.id) ?? profile;
    const remainingActivityCarryovers = getAllActivityCarryovers(freshForClear).filter((item) => item.sourceDay !== day);
    const clearsActivityCalories = remainingActivityCarryovers.length !== getAllActivityCarryovers(freshForClear).length;
    if (clearsActivityCalories || freshForClear.activityStepCarryover?.sourceDay === day) {
      upsertProfile({
        ...freshForClear,
        activityCarryovers: remainingActivityCarryovers.length > 0 ? remainingActivityCarryovers : undefined,
        activityCarryover: undefined,
        activityStepCarryover: freshForClear.activityStepCarryover?.sourceDay === day ? undefined : freshForClear.activityStepCarryover,
      });
    }
    setMessage(previewEffective === 0
      ? "Daily activity saved. Today is balanced."
      : "Daily activity saved. Choose how to balance tomorrow below.");
  }

  function chooseBalance(choice: "tomorrow" | "steps") {
    if (!existing || !savedBalance || savedBalance.adjustmentKcal === 0) return;
    upsertActivityCheckIn({ ...existing, balanceChoice: choice, updatedAt: new Date().toISOString() });

    const freshProfile = listProfiles().find((item) => item.id === profile.id) ?? profile;
    const targetProfile = freshProfile;
    const effectiveKcal = savedBalance.adjustmentKcal;
    const otherActivityCarryovers = getAllActivityCarryovers(targetProfile).filter((item) => item.sourceDay !== day);

    if (choice === "tomorrow" && savedBalance.reason) {
      const candidate: ActivityCarryover = {
        forDay: balanceTargetDay,
        sourceDay: day,
        adjustmentKcal: effectiveKcal,
        reason: savedBalance.reason,
      };
      const scheduledCarryovers = normalizeActivityCarryovers({
        carryovers: [...otherActivityCarryovers, candidate],
        foodCarryovers: getAllFoodCarryovers(targetProfile),
        today: currentDay,
        baseTarget,
        floor: PENALTY_FLOOR_KCAL,
      });
      upsertProfile({
        ...targetProfile,
        activityCarryovers: scheduledCarryovers.length > 0 ? scheduledCarryovers : undefined,
        activityCarryover: undefined,
        activityStepCarryover: targetProfile.activityStepCarryover?.sourceDay === day ? undefined : targetProfile.activityStepCarryover,
      });
      const sourceSchedule = scheduledCarryovers.filter((item) => item.sourceDay === day);
      if (effectiveKcal < 0) {
        const details = sourceSchedule.map((item) => {
          const foodAdjustment = getFoodCarryoverForDay(targetProfile, item.forDay);
          const activityAdjustment = getActivityCarryoverForDay({ activityCarryovers: scheduledCarryovers }, item.forDay);
          const scheduledTarget = Math.max(PENALTY_FLOOR_KCAL, baseTarget + foodAdjustment + activityAdjustment);
          return `${formatDayShort(item.forDay)} removes ${compactNumber(Math.abs(item.adjustmentKcal))} kcal and sets the target to ${compactNumber(scheduledTarget)} kcal.`;
        }).join(" ");
        setMessage(`${compactNumber(Math.abs(effectiveKcal))} kcal activity penalty will be spread across ${sourceSchedule.length} ${sourceSchedule.length === 1 ? "day" : "days"}. ${details}`);
      } else {
        setMessage(`${compactNumber(effectiveKcal)} kcal will be added to ${formatDayShort(balanceTargetDay)}'s target.`);
      }
    } else {
      const equivalentSteps = estimateEquivalentSteps(effectiveKcal, targetProfile.metrics.weightKg);
      const adjustmentSteps = effectiveKcal > 0
        ? -Math.min(equivalentSteps, basePlan.stepGoal)
        : equivalentSteps;
      const existingStep = targetProfile.activityStepCarryover;
      let finalSteps = adjustmentSteps;
      if (existingStep && existingStep.forDay === balanceTargetDay) {
        finalSteps += existingStep.adjustmentSteps;
      }
      upsertProfile({
        ...targetProfile,
        activityCarryovers: otherActivityCarryovers.length > 0 ? otherActivityCarryovers : undefined,
        activityCarryover: undefined,
        activityStepCarryover: {
          forDay: balanceTargetDay,
          sourceDay: day,
          adjustmentSteps: finalSteps,
        },
      });
      const isStacked = Boolean(existingStep && existingStep.forDay === balanceTargetDay);
      setMessage(
        isStacked
          ? `${compactNumber(Math.abs(finalSteps))} steps total will be ${finalSteps > 0 ? "added to" : "removed from"} ${formatDayShort(balanceTargetDay)}'s target.`
          : finalSteps > 0
            ? `${compactNumber(finalSteps)} steps will be added to ${formatDayShort(balanceTargetDay)}'s target.`
            : `${compactNumber(Math.abs(finalSteps))} steps will be removed from ${formatDayShort(balanceTargetDay)}'s target.`
      );
    }
  }

  return (
    <section data-testid="activity-balance-section" className="scroll-mt-20 overflow-hidden rounded-[var(--radius-lg)] border border-accent/20 bg-gradient-to-br from-[#101c25] via-surface to-surface">
      <div className="relative overflow-hidden border-b border-border px-5 py-5 sm:px-6">
        <div className="pointer-events-none absolute right-0 top-0 h-40 w-40 translate-x-1/4 -translate-y-1/2 rounded-full bg-accent/12 blur-2xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Daily activity</p>
            <h2 className="mt-1 text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Activity balance</h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-text-tertiary">Steps and missed routine sessions can shape tomorrow. Caffeine from logged meals is counted automatically and, like caffeine you add by hand, is added to the same day&apos;s calorie target.</p>
          </div>
          <div className={`rounded-[var(--radius-md)] border px-4 py-3 text-right ${previewEffective > 0 ? "border-success/25 bg-success/8" : previewEffective < 0 ? "border-warning/25 bg-warning/8" : "border-border bg-surface-raised/70"}`}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">Preview balance</p>
            <p className={`mt-0.5 font-mono text-2xl font-bold ${previewEffective > 0 ? "text-success" : previewEffective < 0 ? "text-warning" : "text-text-primary"}`}>
              {(previewEffective > 0 ? "+" : "") + String(previewEffective)} <span className="text-xs font-medium">kcal</span>
            </p>
            {previewBalance.adjustmentKcal >= 0 && previewBalance.adjustmentKcal !== 0 && (
              <p className="mt-1 text-[10px] leading-tight text-text-tertiary">Will transfer to {formatDayShort(balanceTargetDay)}.</p>
            )}
            {previewBalance.adjustmentKcal === 0 && (
              <p className="mt-1 text-[10px] leading-tight text-text-tertiary">No change to tomorrow.</p>
            )}
          </div>
        </div>

        <div className="relative mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-[var(--radius-md)] border border-success/15 bg-surface/70 p-4">
            <div className="flex items-center justify-between text-success"><ActivityIcon kind="steps" /><span className="font-mono text-xs font-semibold">{stepProgress === null ? "No data" : `${stepProgress}%`}</span></div>
            <p className="mt-3 text-xs text-text-tertiary">Steps</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-text-primary">{parsedSteps === undefined ? "Not logged" : compactNumber(parsedSteps)}</p>
            <p className="mt-1 text-[10px] text-text-tertiary">Today&apos;s target: {compactNumber(dailyPlan.stepGoal)} steps</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-overlay"><div className="h-full rounded-full bg-success transition-all" style={{ width: `${stepProgress ?? 0}%` }} /></div>
          </div>
          <div className="rounded-[var(--radius-md)] border border-protein/15 bg-surface/70 p-4">
            <div className="flex items-center justify-between text-protein"><ActivityIcon kind="workout" /><span className="text-[10px] font-semibold uppercase tracking-wider">{scheduledWorkout ? "Planned" : "Recovery"}</span></div>
            <p className="mt-3 text-xs text-text-tertiary">Workout</p>
            <p className="mt-0.5 text-sm font-semibold text-text-primary">{!scheduledWorkout ? "Rest day" : workoutStatus === "done" ? "Completed" : workoutStatus === "missed" ? "Missed" : "Waiting for check in"}</p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-warning/15 bg-surface/70 p-4">
            <div className="flex items-center justify-between text-warning"><ActivityIcon kind="caffeine" /><span className="font-mono text-xs font-semibold">{caffeineEffect.tolerancePercent}%</span></div>
            <p className="mt-3 text-xs text-text-tertiary">Caffeine signal</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-text-primary">about {caffeineEffect.kcal} kcal</p>
            <p className="mt-1 text-[10px] text-text-tertiary">Added to today&apos;s target, adjusted by a {caffeineAverage} mg daily average</p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-5">
          <div>
            <div className="flex items-center gap-2"><span className="text-accent"><ActivityIcon kind="balance" /></span><h3 className="text-sm font-semibold text-text-primary">Log this day</h3></div>
            <p className="mt-1 text-xs text-text-tertiary">A single quick check in keeps the estimate grounded in what actually happened.</p>
          </div>

          <div>
            <Input label="Steps" name="dailySteps" type="text" inputMode="numeric" value={steps} onChange={(event) => setSteps(event.target.value.replace(/\D/g, "").slice(0, 6))} suffix="steps" placeholder={String(dailyPlan.stepGoal)} />
            {parsedSteps !== undefined && parsedSteps > 60000 && <p className="mt-2 text-[10px] text-warning">This is an unusually high step count. Double check the value before saving.</p>}
            {carriedSteps !== 0 && (
              <div className={`mt-2 rounded-[var(--radius-sm)] border px-3 py-2 text-[10px] ${carriedSteps > 0 ? "border-warning/25 bg-warning/6 text-warning" : "border-success/25 bg-success/6 text-success"}`}>
                The previous balance changed the normal {compactNumber(basePlan.stepGoal)} step target by {carriedSteps > 0 ? "+" : ""}{compactNumber(carriedSteps)} steps.
              </div>
            )}
          </div>

          {scheduledWorkout ? (
            <div>
              <p className="text-xs font-medium text-text-secondary">Today was a workout day. Did you train?</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setWorkoutStatus("done")} className={`rounded-[var(--radius-sm)] border p-3 text-left transition-all ${workoutStatus === "done" ? "border-success/40 bg-success/10 text-success" : "border-border bg-surface-raised text-text-secondary hover:border-border-strong"}`}>
                  <span className="block text-sm font-semibold">Yes, completed</span><span className="mt-1 block text-[10px] opacity-75">Already included in your routine</span>
                </button>
                <button type="button" onClick={() => setWorkoutStatus("missed")} className={`rounded-[var(--radius-sm)] border p-3 text-left transition-all ${workoutStatus === "missed" ? "border-warning/40 bg-warning/10 text-warning" : "border-border bg-surface-raised text-text-secondary hover:border-border-strong"}`}>
                  <span className="block text-sm font-semibold">No, missed</span><span className="mt-1 block text-[10px] opacity-75">Offers a small optional balance</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/60 p-3 text-xs text-text-tertiary">Today is a recovery day in your saved routine.</div>
          )}

          <div>
            <div className="flex items-center justify-between gap-3"><p className="text-xs font-medium text-text-secondary">Caffeine</p><span className={`text-[10px] font-semibold ${totalCaffeine > 400 ? "text-danger" : "text-text-tertiary"}`}>{totalCaffeine > 400 ? "High intake today" : "Food credit stays unchanged"}</span></div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Input label="Caffeine added by hand" name="dailyCaffeine" type="text" inputMode="decimal" value={caffeineMg} onChange={(event) => setCaffeineMg(sanitizeDecimalInput(event.target.value))} suffix="mg" />
              <Input label="Last caffeine" name="lastCaffeineTime" type="time" value={lastCaffeineTime} onChange={(event) => setLastCaffeineTime(event.target.value)} />
            </div>
            <div className="mt-3 rounded-[var(--radius-sm)] border border-border bg-surface-raised/60 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-xs font-medium text-text-secondary">Total caffeine today</p>
                <p className={`font-mono text-lg font-semibold ${totalCaffeine > 400 ? "text-danger" : "text-text-primary"}`}>{Math.round(totalCaffeine)} mg</p>
              </div>
              <p className="mt-1 font-mono text-[10px] text-text-tertiary">
                {Math.round(parsedCaffeine)} mg by hand + {foodCaffeine} mg from logged meals
              </p>
              {caffeineMeals.length > 0 ? (
                <ul className="mt-2 space-y-1 border-t border-border pt-2">
                  {caffeineMeals.map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="truncate text-text-tertiary">{entry.mealName}</span>
                      <span className="shrink-0 font-mono text-warning">{Math.round(entry.totalCaffeineMg ?? 0)} mg</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 border-t border-border pt-2 text-[10px] leading-relaxed text-text-tertiary">
                  Caffeine estimated for a logged meal lands here on its own. Use the field above only for drinks you did not log as food.
                </p>
              )}
            </div>
          </div>

          <Button type="button" onClick={saveToday} className="w-full" disabled={futureDay}>Save daily activity</Button>
          {message && <p role="status" className="rounded-[var(--radius-sm)] border border-accent/20 bg-accent/8 p-3 text-xs text-text-secondary">{message}</p>}

          {!futureDay && existing && savedBalance && savedEffective !== 0 && !existing.balanceChoice && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="balance-modal-title">
              <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" />
              <div className={`relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[var(--radius-lg)] border shadow-2xl ${savedEffective > 0 ? "border-success/30 bg-gradient-to-br from-success/12 via-surface to-surface" : "border-warning/30 bg-gradient-to-br from-warning/12 via-surface to-surface"}`}>
                <div className={`pointer-events-none absolute right-0 top-0 h-32 w-32 translate-x-1/3 -translate-y-1/3 rounded-full blur-2xl ${savedEffective > 0 ? "bg-success/18" : "bg-warning/18"}`} />
                <div className="relative p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <p className={`text-xs font-semibold uppercase tracking-[0.12em] ${savedEffective > 0 ? "text-success" : "text-warning"}`}>{savedEffective > 0 ? "Movement reward" : "Movement balance"}</p>
                      <h3 id="balance-modal-title" className="mt-1 text-lg font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>Choose how tomorrow should change</h3>
                      <p className="mt-1 max-w-md text-xs leading-relaxed text-text-tertiary">{savedEffective > 0 ? "Use the extra movement for more food or earn an easier step day." : "Balance the shortfall with a lower calorie target or more steps."}</p>
                    </div>
                    <div className={`shrink-0 rounded-[var(--radius-sm)] border px-3 py-2 text-right ${savedEffective > 0 ? "border-success/25 bg-success/10" : "border-warning/25 bg-warning/10"}`}>
                      <span className={`block font-mono text-xl font-bold ${savedEffective > 0 ? "text-success" : "text-warning"}`}>{savedEffective > 0 ? "+" : ""}{savedEffective}</span>
                      <span className="block text-[9px] uppercase tracking-[0.1em] text-text-tertiary">kcal equivalent</span>
                    </div>
                  </div>

                  {savedBreakdown && (
                    <BalanceBreakdown
                      breakdown={savedBreakdown}
                      weightKg={profile.metrics.weightKg}
                      targetDayLabel={formatDayShort(balanceTargetDay)}
                    />
                  )}

                  <div className="mt-4 rounded-[var(--radius-md)] border border-accent/20 bg-surface-raised/70 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">When will it apply</p>
                    <div className="mt-2 space-y-1.5 text-xs leading-relaxed">
                      <p className="text-text-secondary">
                        Source day: <span className="font-semibold text-text-primary">{formatDayDetail(day)}</span>
                      </p>
                      <p className="text-text-secondary">
                        Target day: <span className="font-semibold text-accent">{formatDayDetail(balanceTargetDay)}</span>{" "}
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${savedEffective > 0 ? "bg-success/12 text-success border border-success/20" : "bg-warning/12 text-warning border border-warning/20"}`}>tomorrow</span>
                      </p>
                      {pastDay ? (
                        <p className="pt-1 text-[11px] leading-relaxed text-warning">
                          This past entry is not for the historical next day <span className="font-semibold">{formatDayShort(addDays(day, 1))}</span>. It applies to tomorrow from today <span className="font-semibold">{formatDayShort(balanceTargetDay)}</span>. Today is <span className="font-mono text-[11px]">{formatDayShort(currentDay)}</span>, so the balance moves directly to tomorrow.
                        </p>
                      ) : (
                        <p className="pt-1 text-[11px] leading-relaxed text-text-tertiary">
                          This balance will apply tomorrow <span className="font-semibold text-text-primary">{formatDayShort(balanceTargetDay)} ({new Date(`${balanceTargetDay}T12:00:00.000Z`).toLocaleDateString("en-US", { weekday: "long" })})</span>.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <button type="button" onClick={() => chooseBalance("tomorrow")} className="group rounded-[var(--radius-md)] border p-4 text-left transition-all border-border bg-surface-raised/80 hover:border-accent/40 hover:bg-accent/8 hover:shadow-md">
                      <span className="flex items-center justify-between gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-accent/12 text-accent"><ActivityIcon kind="balance" /></span>
                        <span className="font-mono text-sm font-bold text-accent">{savedEffective > 0 ? "+" : ""}{savedEffective} kcal</span>
                      </span>
                      <span className="mt-3 block text-sm font-semibold text-text-primary">{savedEffective > 0 ? "More food tomorrow" : "Lower calorie target"}</span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-text-tertiary">{savedEffective > 0 ? "Keep the normal step target and add the reward to food." : `Keep the normal step target and reduce tomorrow's food target by ${compactNumber(Math.abs(savedEffective))} kcal.`}</span>
                    </button>

                    <button type="button" onClick={() => chooseBalance("steps")} className={`group rounded-[var(--radius-md)] border p-4 text-left transition-all ${savedEffective > 0 ? "border-border bg-surface-raised/80 hover:border-success/40 hover:bg-success/8" : "border-border bg-surface-raised/80 hover:border-warning/40 hover:bg-warning/8"} hover:shadow-md`}>
                      <span className="flex items-center justify-between gap-3">
                        <span className={`flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] ${savedEffective > 0 ? "bg-success/12 text-success" : "bg-warning/12 text-warning"}`}><ActivityIcon kind="steps" /></span>
                        <span className="text-right">
                          <span className={`block font-mono text-base font-bold ${savedEffective > 0 ? "text-success" : "text-warning"}`}>{compactNumber(tomorrowStepTarget)} steps</span>
                          <span className="mt-0.5 block font-mono text-[9px] font-semibold text-text-tertiary">{tomorrowStepAdjustment > 0 ? "+" : ""}{compactNumber(tomorrowStepAdjustment)} balance</span>
                        </span>
                      </span>
                      <span className="mt-3 block text-sm font-semibold text-text-primary">{savedEffective > 0 ? "Easier step day" : "Tomorrow's step target"}</span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-text-tertiary">{savedEffective > 0
                        ? savedEquivalentSteps > basePlan.stepGoal
                          ? "Set tomorrow to a rest target."
                          : `Keep food unchanged. Tomorrow's normal ${compactNumber(basePlan.stepGoal)} target becomes ${compactNumber(tomorrowStepTarget)} steps.`
                        : `Keep food unchanged. Tomorrow's normal ${compactNumber(basePlan.stepGoal)} target becomes ${compactNumber(tomorrowStepTarget)} steps.`}</span>
                    </button>
                  </div>

                  <div className="mt-5 rounded-[var(--radius-md)] border border-danger/25 bg-danger-bg p-3 flex gap-2.5 items-start">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-danger/15 text-danger text-xs font-bold">!</span>
                    <div>
                      <p className="text-xs font-semibold text-danger">You cannot continue without closing</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">This alert stays locked in the center of the screen. There is no close icon. You must select one of the two options above to continue. You cannot interact with the background until you choose.</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {!futureDay && existing && savedBalance && savedEffective !== 0 && existing.balanceChoice && (
            <div className={`relative overflow-hidden rounded-[var(--radius-lg)] border p-4 ${savedEffective > 0 ? "border-success/25 bg-success/8" : "border-warning/25 bg-warning/8"}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">Selected balance</p>
                  <p className="mt-1 text-sm font-semibold text-text-primary">
                    {existing.balanceChoice === "tomorrow" ? (savedEffective > 0 ? `Tomorrow +${savedEffective} kcal` : `Tomorrow ${savedEffective} kcal`) : `${tomorrowStepAdjustment > 0 ? "+" : ""}${compactNumber(Math.abs(tomorrowStepAdjustment))} steps`}
                    <span className="ml-2 font-normal text-text-tertiary">· {formatDayShort(balanceTargetDay)}</span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-tertiary">From {formatDayShort(day)} to {formatDayShort(balanceTargetDay)} · {existing.balanceChoice === "tomorrow" ? "Calorie balance" : "Step balance"}</p>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${savedEffective > 0 ? "border-success/20 bg-success/10 text-success" : "border-warning/20 bg-warning/10 text-warning"}`}>{savedEffective > 0 ? "+" : ""}{savedEffective} kcal</span>
              </div>
              {savedBreakdown && (
                <BalanceBreakdown
                  breakdown={savedBreakdown}
                  weightKg={profile.metrics.weightKg}
                  targetDayLabel={formatDayShort(balanceTargetDay)}
                />
              )}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised/55 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">Your routine</p>
            <h3 className="mt-1 text-sm font-semibold text-text-primary">{workoutLimits.min} to {workoutLimits.max} training days</h3>
            <p className="mt-1 text-[10px] leading-relaxed text-text-tertiary">Based on your {profile.metrics.activityLevel === "veryActive" ? "very active" : profile.metrics.activityLevel} activity level.</p>
            <div className="mt-4 grid grid-cols-7 gap-1">
              {WEEK_DAYS.map((item) => {
                const selected = routine.workoutDays.includes(item.value);
                return <button key={item.value} type="button" onClick={() => toggleWorkoutDay(item.value)} aria-pressed={selected} className={`aspect-square rounded-[var(--radius-xs)] border text-[10px] font-semibold transition-all ${selected ? "border-accent/40 bg-accent/15 text-accent" : "border-border bg-surface text-text-tertiary hover:border-border-strong"}`}>{item.label}</button>;
              })}
            </div>
            {!routineDaysValid ? (
              <div role="alert" className="mt-3 rounded-[var(--radius-sm)] border border-danger/25 bg-danger-bg p-3">
                <p className="text-[10px] font-semibold text-danger">Routine was not saved</p>
                <p className="mt-1 text-[10px] leading-relaxed text-text-secondary">Choose at least {workoutLimits.min} workout days. You currently have {routine.workoutDays.length} selected.</p>
              </div>
            ) : routineChanged ? (
              <div role="status" className="mt-3 rounded-[var(--radius-sm)] border border-accent/20 bg-accent/8 p-3 text-[10px] leading-relaxed text-text-secondary">Routine is valid. Save to apply your changes.</div>
            ) : null}
            <div className="mt-4 space-y-3">
              <Input label="Daily step baseline" name="stepGoal" type="text" inputMode="numeric" value={String(routine.stepGoal)} onChange={(event) => updateRoutine({ stepGoal: Number(event.target.value.replace(/\D/g, "").slice(0, 5)) || 0 })} suffix="steps" hint="Sets the neutral point for step calories" />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Workout length" name="workoutMinutes" type="text" inputMode="numeric" value={String(routine.workoutMinutes)} onChange={(event) => updateRoutine({ workoutMinutes: Number(event.target.value.replace(/\D/g, "").slice(0, 3)) || 0 })} suffix="min" />
                <Select label="Intensity" name="workoutIntensity" value={routine.workoutIntensity} onChange={(event) => updateRoutine({ workoutIntensity: event.target.value as ActivityPlan["workoutIntensity"] })}>
                  <option value="light">Light</option><option value="moderate">Moderate</option><option value="hard">Hard</option>
                </Select>
              </div>
            </div>
            <Button type="button" size="sm" variant="secondary" className="mt-4 w-full" onClick={saveRoutine}>Save routine</Button>
            {routineMessage && <p role="status" className="mt-2 text-[10px] leading-relaxed text-text-tertiary">{routineMessage}</p>}
          </div>

          <div className="rounded-[var(--radius-md)] border border-border bg-gradient-to-br from-surface-raised to-surface p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-text-tertiary">Last 14 days</p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div><p className="font-mono text-lg font-semibold text-success">{recentStats.averageSteps > 0 ? compactNumber(recentStats.averageSteps) : "None"}</p><p className="mt-1 text-[10px] text-text-tertiary">Average steps</p></div>
              <div><p className="font-mono text-lg font-semibold text-protein">{recentStats.completed}</p><p className="mt-1 text-[10px] text-text-tertiary">Sessions done</p></div>
              <div><p className="font-mono text-lg font-semibold text-warning">{caffeineAverage}</p><p className="mt-1 text-[10px] text-text-tertiary">Caffeine mg</p></div>
            </div>
            <p className="mt-4 border-t border-border pt-3 text-[10px] leading-relaxed text-text-tertiary">The daily average covers caffeine you entered by hand and caffeine estimated for logged meals. The estimate becomes smaller as your recent daily average rises, and the kcal it produces is added to that day&apos;s calorie target. It is a low confidence estimate.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}
