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
import type { ActivityCarryover, ActivityCheckIn, ActivityLevel, ActivityPlan, Profile, WorkoutStatus } from "@/lib/storage";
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
import { useI18n, type MessageKey, type Translator } from "@/lib/i18n";
import { Button, Input, Select } from "./ui";

/** Monday first, the way a weekly routine is usually read. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

function todayISO(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 2026-11-01 is a Sunday, so weekday index n falls n days later in that week. */
function weekdayLabel(index: number, translator: Translator): string {
  return translator.day(`2026-11-0${index + 1}`, { weekday: "short" });
}

const LEVEL_KEYS: Record<ActivityLevel, MessageKey> = {
  sedentary: "level.sedentary.short",
  light: "level.light.short",
  moderate: "level.moderate.short",
  active: "level.active.short",
  veryActive: "level.veryActive.short",
};

const INTENSITY_KEYS: Record<ActivityPlan["workoutIntensity"], MessageKey> = {
  light: "activity.intensity.light",
  moderate: "activity.intensity.moderate",
  hard: "activity.intensity.hard",
};

type IconKind = "steps" | "workout" | "caffeine" | "balance" | "alert";

function ActivityIcon({ kind, className = "h-5 w-5" }: { kind: IconKind; className?: string }) {
  const paths: Record<IconKind, React.ReactNode> = {
    steps: <><path d="M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" /><path d="M15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" /></>,
    workout: <><path d="M6.5 9.5v5M17.5 9.5v5M3.5 11v2M20.5 11v2M6.5 12h11" /><path d="M9 6.5c.8-1.5 1.8-2.3 3-2.3s2.2.8 3 2.3" /></>,
    caffeine: <><path d="M5 7.5h11v6.2a4.8 4.8 0 01-4.8 4.8H9.8A4.8 4.8 0 015 13.7V7.5z" /><path d="M16 9h1.5a2.5 2.5 0 010 5H16M8 4.5c0-1 1-1 1-2M12 4.5c0-1 1-1 1-2" /></>,
    balance: <path d="M12 3.5v17M5 7h14M7.5 7l-3 6h6l-3-6zM16.5 7l-3 6h6l-3-6z" />,
    alert: <path d="M12 8v5m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />,
  };
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
}

function BreakdownRow({ kind, label, detail, formula, kcal, positive }: {
  kind: "steps" | "workout";
  label: string;
  detail: string;
  formula: string;
  kcal: string;
  positive: boolean;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <span className="flex min-w-0 items-start gap-3">
        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${positive ? "bg-success/12 text-success" : "bg-warning/12 text-warning"}`}>
          <ActivityIcon kind={kind} className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-text-primary">{label}</span>
          <span className="block text-[13px] leading-snug text-text-tertiary">{detail}</span>
          <span className="block font-mono text-xs leading-snug text-text-tertiary">{formula}</span>
        </span>
      </span>
      <span className={`shrink-0 font-mono text-sm font-bold tabular-nums ${positive ? "text-success" : "text-warning"}`}>{kcal}</span>
    </li>
  );
}

/** Itemises the balance so the number in the header is never an unexplained total. */
function BalanceBreakdown({ breakdown, weightKg, targetDayLabel }: {
  breakdown: ActivityBalanceBreakdown;
  weightKg: number;
  targetDayLabel: string;
}) {
  const { t, number } = useI18n();
  const signed = (value: number) => `${value > 0 ? "+" : ""}${number(Math.round(value))} kcal`;
  const steps = breakdown.steps;
  const workout = breakdown.workout;
  const stepDetail = !steps
    ? ""
    : steps.difference < 0
      ? t("activity.breakdown.stepsShort", { logged: number(steps.logged), goal: number(steps.goal), diff: number(Math.abs(steps.difference)) })
      : steps.difference > 0
        ? t("activity.breakdown.stepsExtra", { logged: number(steps.logged), goal: number(steps.goal), diff: number(steps.difference) })
        : t("activity.breakdown.stepsExact", { logged: number(steps.logged) });
  return (
    <div className="mt-4 rounded-[var(--radius-lg)] bg-surface-raised p-4">
      <p className="text-sm font-semibold text-text-secondary">{t("activity.breakdown.title")}</p>
      <ul className="mt-1 divide-y divide-border">
        {steps && (
          <BreakdownRow
            kind="steps"
            label={t("activity.steps")}
            detail={stepDetail}
            formula={t("activity.breakdown.stepsFormula", { diff: number(Math.abs(steps.difference)), perStep: steps.kcalPerStep.toFixed(3), kg: Math.round(weightKg) })}
            kcal={signed(steps.kcal)}
            positive={steps.kcal >= 0}
          />
        )}
        {workout && (
          <BreakdownRow
            kind="workout"
            label={t("activity.breakdown.missedWorkout")}
            detail={t("activity.breakdown.workoutDetail", { minutes: workout.minutes, intensity: t(INTENSITY_KEYS[workout.intensity]).toLowerCase() })}
            formula={t("activity.breakdown.workoutFormula", { met: workout.met, kg: Math.round(weightKg), minutes: workout.minutes })}
            kcal={signed(workout.kcal)}
            positive={workout.kcal >= 0}
          />
        )}
        {!steps && !workout && <li className="py-2.5 text-[13px] text-text-tertiary">{t("activity.breakdown.none")}</li>}
      </ul>
      <p className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2.5 text-sm">
        <span className="font-semibold text-text-primary">{t("activity.breakdown.transfers", { date: targetDayLabel })}</span>
        <span className={`font-mono font-bold tabular-nums ${breakdown.rawKcal >= 0 ? "text-success" : "text-warning"}`}>{signed(breakdown.rawKcal)}</span>
      </p>
    </div>
  );
}

function SummaryTile({ icon, tone, label, value, detail, children, numeric = true }: { icon: IconKind; tone: string; label: string; value: string; detail?: string; children?: React.ReactNode; numeric?: boolean }) {
  return (
    <div className="min-w-0 rounded-[var(--radius-lg)] bg-surface-raised p-3">
      <span className={tone}><ActivityIcon kind={icon} className="h-5 w-5" /></span>
      <p className="mt-2 truncate text-xs text-text-tertiary">{label}</p>
      <p className={`mt-0.5 truncate text-[15px] font-semibold text-text-primary tabular-nums ${numeric ? "font-mono" : ""}`}>{value}</p>
      {detail && <p className="mt-0.5 text-[11px] leading-tight text-text-tertiary">{detail}</p>}
      {children}
    </div>
  );
}

export default function ActivityBalancePanel({ profile, day, baseTarget }: { profile: Profile; day: string; baseTarget: number }) {
  const translator = useI18n();
  const { t, number } = translator;
  const formatShort = (value: string) => translator.day(value, { weekday: "short", day: "numeric", month: "short" });
  const formatLong = (value: string) => translator.day(value, { weekday: "long", day: "numeric", month: "long" });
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
  const signedKcal = (value: number) => `${value > 0 ? "+" : ""}${number(Math.round(value))} kcal`;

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
        setRoutineMessage(t("activity.routine.tooMany", { max: workoutLimits.max }));
        return current;
      }
      return { ...current, workoutDays: [...current.workoutDays, value].sort() };
    });
  }

  function saveRoutine() {
    if (routine.workoutDays.length < workoutLimits.min || routine.workoutDays.length > workoutLimits.max) {
      setRoutineMessage(t("activity.routine.daysRange", { min: workoutLimits.min, max: workoutLimits.max }));
      return;
    }
    if (!Number.isInteger(routine.stepGoal) || routine.stepGoal < 1000 || routine.stepGoal > 50000) {
      setRoutineMessage(t("activity.routine.stepRange"));
      return;
    }
    if (!Number.isInteger(routine.workoutMinutes) || routine.workoutMinutes < 10 || routine.workoutMinutes > 240) {
      setRoutineMessage(t("activity.routine.minutesRange"));
      return;
    }
    upsertProfile({ ...profile, activityPlan: { ...routine, stepGoalCustomized: true } });
    setRoutineMessage(t("activity.routine.saved"));
  }

  function updateRoutine(values: Partial<ActivityPlan>) {
    setRoutine((current) => ({ ...current, ...values }));
    setRoutineMessage(null);
  }

  function saveToday() {
    if (futureDay) {
      setMessage(t("activity.msg.future"));
      return;
    }
    if (parsedSteps !== undefined && (!Number.isInteger(parsedSteps) || parsedSteps < 0 || parsedSteps > 100000)) {
      setMessage(t("activity.msg.steps"));
      return;
    }
    if (!Number.isFinite(parsedCaffeine) || parsedCaffeine < 0 || parsedCaffeine > 1000) {
      setMessage(t("activity.msg.caffeine"));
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
    setMessage(previewEffective === 0 ? t("activity.msg.savedBalanced") : t("activity.msg.savedChoose"));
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
          return t("activity.msg.penaltyRow", { date: formatShort(item.forDay), kcal: number(Math.abs(item.adjustmentKcal)), target: number(scheduledTarget) });
        }).join(" ");
        setMessage(`${translator.plural(sourceSchedule.length, "activity.msg.penaltySpread.one", "activity.msg.penaltySpread.other", { kcal: number(Math.abs(effectiveKcal)) })} ${details}`);
      } else {
        setMessage(t("activity.msg.rewardAdded", { kcal: number(effectiveKcal), date: formatShort(balanceTargetDay) }));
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
      const params = { steps: number(Math.abs(finalSteps)), date: formatShort(balanceTargetDay) };
      setMessage(
        isStacked
          ? t(finalSteps > 0 ? "activity.msg.stepsTotalAdded" : "activity.msg.stepsTotalRemoved", params)
          : t(finalSteps > 0 ? "activity.msg.stepsAdded" : "activity.msg.stepsRemoved", params),
      );
    }
  }

  const positiveSaved = savedEffective > 0;
  const choicePending = !futureDay && existing && savedBalance && savedEffective !== 0 && !existing.balanceChoice;

  return (
    <div className="space-y-4">
      <section data-testid="activity-balance-section" aria-labelledby="activity-title" className="scroll-mt-24 rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="activity-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("activity.title")}</h2>
            <p className="mt-0.5 text-[13px] leading-snug text-text-tertiary">{t("activity.subtitle")}</p>
          </div>
          <p className={`shrink-0 rounded-[var(--radius-md)] px-3 py-2 text-right ${previewEffective > 0 ? "bg-success/10" : previewEffective < 0 ? "bg-warning/10" : "bg-surface-raised"}`}>
            <span className={`block font-mono text-lg font-bold leading-tight tabular-nums ${previewEffective > 0 ? "text-success" : previewEffective < 0 ? "text-warning" : "text-text-primary"}`}>{signedKcal(previewEffective)}</span>
            <span className="block text-[11px] leading-tight text-text-tertiary">
              {previewEffective === 0 ? t("activity.preview.none") : t("activity.preview.to", { date: formatShort(balanceTargetDay) })}
            </span>
          </p>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <SummaryTile
            icon="steps"
            tone="text-success"
            label={t("activity.steps")}
            numeric={parsedSteps !== undefined}
            value={parsedSteps === undefined ? t("activity.notLogged") : number(parsedSteps)}
            detail={t("activity.ofGoal", { goal: number(dailyPlan.stepGoal) })}
          >
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-overlay" aria-hidden="true">
              <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${stepProgress ?? 0}%` }} />
            </div>
          </SummaryTile>
          <SummaryTile
            icon="workout"
            tone="text-protein"
            label={t("activity.workout")}
            numeric={false}
            value={!scheduledWorkout ? t("activity.workout.rest") : workoutStatus === "done" ? t("activity.workout.done") : workoutStatus === "missed" ? t("activity.workout.missed") : t("activity.workout.waiting")}
            detail={scheduledWorkout ? t("activity.workout.planned", { minutes: basePlan.workoutMinutes }) : t("activity.workout.recovery")}
          />
          <SummaryTile
            icon="caffeine"
            tone="text-warning"
            label={t("activity.caffeine")}
            value={`+${number(caffeineEffect.kcal)} kcal`}
            detail={t("activity.caffeine.effect", { percent: caffeineEffect.tolerancePercent })}
          />
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <Input
              label={t("activity.steps")}
              name="dailySteps"
              type="text"
              inputMode="numeric"
              value={steps}
              onChange={(event) => setSteps(event.target.value.replace(/\D/g, "").slice(0, 6))}
              suffix={t("activity.stepsUnit")}
              placeholder={String(dailyPlan.stepGoal)}
            />
            {parsedSteps !== undefined && parsedSteps > 60000 && <p className="mt-2 text-[13px] text-warning">{t("activity.stepsHigh")}</p>}
            {carriedSteps !== 0 && (
              <p className={`mt-2 rounded-[var(--radius-md)] px-3 py-2 text-[13px] ${carriedSteps > 0 ? "bg-warning/10 text-warning" : "bg-success/10 text-success"}`}>
                {t("activity.carriedSteps", { goal: number(basePlan.stepGoal), steps: `${carriedSteps > 0 ? "+" : ""}${number(carriedSteps)}` })}
              </p>
            )}
          </div>

          {scheduledWorkout ? (
            <fieldset>
              <legend className="text-sm font-medium text-text-secondary">{t("activity.workout.question")}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setWorkoutStatus("done")}
                  aria-pressed={workoutStatus === "done"}
                  className={`min-h-16 rounded-[var(--radius-lg)] border p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${workoutStatus === "done" ? "border-success/50 bg-success/12 text-success" : "border-border bg-surface-raised text-text-secondary"}`}
                >
                  <span className="block text-[15px] font-semibold">{t("activity.workout.yes")}</span>
                  <span className="mt-0.5 block text-xs opacity-80">{t("activity.workout.yesHint")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkoutStatus("missed")}
                  aria-pressed={workoutStatus === "missed"}
                  className={`min-h-16 rounded-[var(--radius-lg)] border p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${workoutStatus === "missed" ? "border-warning/50 bg-warning/12 text-warning" : "border-border bg-surface-raised text-text-secondary"}`}
                >
                  <span className="block text-[15px] font-semibold">{t("activity.workout.no")}</span>
                  <span className="mt-0.5 block text-xs opacity-80">{t("activity.workout.noHint")}</span>
                </button>
              </div>
            </fieldset>
          ) : (
            <p className="rounded-[var(--radius-lg)] bg-surface-raised p-3 text-[13px] text-text-tertiary">{t("activity.workout.recoveryDay")}</p>
          )}

          <div>
            <div className="grid grid-cols-2 gap-3">
              <Input label={t("activity.caffeine.byHand")} name="dailyCaffeine" type="text" inputMode="decimal" value={caffeineMg} onChange={(event) => setCaffeineMg(sanitizeDecimalInput(event.target.value))} suffix="mg" />
              <Input label={t("activity.caffeine.last")} name="lastCaffeineTime" type="time" value={lastCaffeineTime} onChange={(event) => setLastCaffeineTime(event.target.value)} />
            </div>
            <div className="mt-3 rounded-[var(--radius-lg)] bg-surface-raised p-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-medium text-text-secondary">{t("activity.caffeine.total")}</p>
                <p className={`font-mono text-lg font-semibold tabular-nums ${totalCaffeine > 400 ? "text-danger" : "text-text-primary"}`}>{number(Math.round(totalCaffeine))} mg</p>
              </div>
              <p className="mt-0.5 font-mono text-xs text-text-tertiary tabular-nums">
                {t("activity.caffeine.split", { hand: number(Math.round(parsedCaffeine)), food: number(foodCaffeine) })}
              </p>
              {totalCaffeine > 400 && <p className="mt-1 text-[13px] font-semibold text-danger">{t("activity.caffeine.high")}</p>}
              {caffeineMeals.length > 0 ? (
                <ul className="mt-2 space-y-1 border-t border-border pt-2">
                  {caffeineMeals.map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="truncate text-text-tertiary">{entry.mealName}</span>
                      <span className="shrink-0 font-mono text-warning">{number(Math.round(entry.totalCaffeineMg ?? 0))} mg</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 border-t border-border pt-2 text-xs leading-relaxed text-text-tertiary">{t("activity.caffeine.mealsHint")}</p>
              )}
            </div>
          </div>

          <Button type="button" size="lg" onClick={saveToday} className="w-full" disabled={futureDay}>{t("activity.save")}</Button>
          {message && <p role="status" className="rounded-[var(--radius-md)] bg-accent/10 p-3 text-sm text-text-secondary">{message}</p>}

          {!futureDay && existing && savedBalance && savedEffective !== 0 && existing.balanceChoice && (
            <div className={`rounded-[var(--radius-lg)] p-4 ${positiveSaved ? "bg-success/10" : "bg-warning/10"}`}>
              <p className="text-[13px] text-text-tertiary">{t("activity.selected.title")}</p>
              <p className="mt-1 text-[15px] font-semibold text-text-primary">
                {existing.balanceChoice === "tomorrow"
                  ? t("activity.selected.kcal", { kcal: signedKcal(savedEffective), date: formatShort(balanceTargetDay) })
                  : t("activity.selected.steps", { steps: `${tomorrowStepAdjustment > 0 ? "+" : tomorrowStepAdjustment < 0 ? "−" : ""}${number(Math.abs(tomorrowStepAdjustment))}`, date: formatShort(balanceTargetDay) })}
              </p>
              <p className="mt-0.5 text-xs text-text-tertiary">
                {t(existing.balanceChoice === "tomorrow" ? "activity.selected.calorieRoute" : "activity.selected.stepRoute", { from: formatShort(day), to: formatShort(balanceTargetDay) })}
              </p>
              {savedBreakdown && <BalanceBreakdown breakdown={savedBreakdown} weightKg={profile.metrics.weightKg} targetDayLabel={formatShort(balanceTargetDay)} />}
            </div>
          )}
        </div>
      </section>

      {choicePending && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="balance-modal-title">
          <div className="sheet-scrim absolute inset-0 bg-black/70" />
          <div className="sheet-panel relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[var(--radius-xl)] border border-border-strong bg-surface sm:rounded-[var(--radius-xl)]" style={{ paddingBottom: "var(--safe-bottom)" }}>
            <div className="p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className={`text-sm font-semibold ${positiveSaved ? "text-success" : "text-warning"}`}>{t(positiveSaved ? "activity.choice.reward" : "activity.choice.balance")}</p>
                  <h3 id="balance-modal-title" className="mt-0.5 text-xl font-bold leading-tight text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("activity.choice.title")}</h3>
                </div>
                <p className={`shrink-0 font-mono text-2xl font-bold tabular-nums ${positiveSaved ? "text-success" : "text-warning"}`}>{signedKcal(savedEffective)}</p>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-text-secondary">{t(positiveSaved ? "activity.choice.rewardHint" : "activity.choice.balanceHint")}</p>

              {savedBreakdown && <BalanceBreakdown breakdown={savedBreakdown} weightKg={profile.metrics.weightKg} targetDayLabel={formatShort(balanceTargetDay)} />}

              <div className="mt-4 rounded-[var(--radius-lg)] bg-accent/[0.08] p-4 text-[13px] leading-relaxed text-text-secondary">
                <p>{t("activity.choice.source", { date: formatLong(day) })}</p>
                <p className="mt-0.5 font-semibold text-accent">{t("activity.choice.target", { date: formatLong(balanceTargetDay) })}</p>
                {pastDay && (
                  <p className="mt-2 text-warning">{t("activity.choice.pastNote", { next: formatShort(addDays(day, 1)), target: formatShort(balanceTargetDay) })}</p>
                )}
              </div>

              <div className="mt-5 grid gap-3">
                <button
                  type="button"
                  onClick={() => chooseBalance("tomorrow")}
                  className="flex items-center gap-4 rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4 text-left outline-none transition-colors active:border-accent/50 active:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent"><ActivityIcon kind="balance" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-text-primary">{t(positiveSaved ? "activity.choice.moreFood" : "activity.choice.lowerTarget")}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-text-tertiary">
                      {positiveSaved ? t("activity.choice.moreFoodHint") : t("activity.choice.lowerTargetHint", { kcal: number(Math.abs(savedEffective)) })}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-sm font-bold text-accent tabular-nums">{signedKcal(savedEffective)}</span>
                </button>

                <button
                  type="button"
                  onClick={() => chooseBalance("steps")}
                  className={`flex items-center gap-4 rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${positiveSaved ? "active:border-success/50 active:bg-success/10" : "active:border-warning/50 active:bg-warning/10"}`}
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${positiveSaved ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}><ActivityIcon kind="steps" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-text-primary">{t(positiveSaved ? "activity.choice.easierSteps" : "activity.choice.moreSteps")}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-text-tertiary">
                      {positiveSaved && savedEquivalentSteps > basePlan.stepGoal
                        ? t("activity.choice.restTarget")
                        : t("activity.choice.stepsHint", { goal: number(basePlan.stepGoal), target: number(tomorrowStepTarget) })}
                    </span>
                  </span>
                  <span className={`shrink-0 text-right font-mono tabular-nums ${positiveSaved ? "text-success" : "text-warning"}`}>
                    <span className="block text-sm font-bold">{number(tomorrowStepTarget)}</span>
                    <span className="block text-[11px] text-text-tertiary">{t("activity.stepsUnit")}</span>
                  </span>
                </button>
              </div>

              <p className="mt-4 flex items-start gap-2 text-[13px] leading-snug text-text-tertiary">
                <ActivityIcon kind="alert" className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
                {t("activity.choice.required")}
              </p>
            </div>
          </div>
        </div>
      )}

      <section aria-labelledby="routine-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <h2 id="routine-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("activity.routine.title")}</h2>
        <p className="mt-0.5 text-[13px] leading-snug text-text-tertiary">
          {t("activity.routine.subtitle", { min: workoutLimits.min, max: workoutLimits.max, level: t(LEVEL_KEYS[profile.metrics.activityLevel]) })}
        </p>
        <div className="mt-4 grid grid-cols-7 gap-1.5" role="group" aria-label={t("activity.routine.days")}>
          {WEEK_ORDER.map((value) => {
            const selected = routine.workoutDays.includes(value);
            return (
              <button
                key={value}
                type="button"
                onClick={() => toggleWorkoutDay(value)}
                aria-pressed={selected}
                className={`flex aspect-square min-h-11 items-center justify-center rounded-full border text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${selected ? "border-accent bg-accent-muted text-accent" : "border-border bg-surface-raised text-text-tertiary"}`}
              >
                {weekdayLabel(value, translator)}
              </button>
            );
          })}
        </div>
        {!routineDaysValid ? (
          <p role="alert" className="mt-3 rounded-[var(--radius-md)] bg-danger/10 p-3 text-[13px] text-danger">
            {t("activity.routine.notEnough", { min: workoutLimits.min, count: routine.workoutDays.length })}
          </p>
        ) : routineChanged ? (
          <p role="status" className="mt-3 rounded-[var(--radius-md)] bg-accent/10 p-3 text-[13px] text-text-secondary">{t("activity.routine.unsaved")}</p>
        ) : null}
        <div className="mt-4 space-y-3">
          <Input
            label={t("activity.routine.stepBaseline")}
            name="stepGoal"
            type="text"
            inputMode="numeric"
            value={String(routine.stepGoal)}
            onChange={(event) => updateRoutine({ stepGoal: Number(event.target.value.replace(/\D/g, "").slice(0, 5)) || 0 })}
            suffix={t("activity.stepsUnit")}
            hint={t("activity.routine.stepBaselineHint")}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t("activity.routine.minutes")}
              name="workoutMinutes"
              type="text"
              inputMode="numeric"
              value={String(routine.workoutMinutes)}
              onChange={(event) => updateRoutine({ workoutMinutes: Number(event.target.value.replace(/\D/g, "").slice(0, 3)) || 0 })}
              suffix={t("activity.minutesUnit")}
            />
            <Select label={t("activity.routine.intensity")} name="workoutIntensity" value={routine.workoutIntensity} onChange={(event) => updateRoutine({ workoutIntensity: event.target.value as ActivityPlan["workoutIntensity"] })}>
              <option value="light">{t("activity.intensity.light")}</option>
              <option value="moderate">{t("activity.intensity.moderate")}</option>
              <option value="hard">{t("activity.intensity.hard")}</option>
            </Select>
          </div>
        </div>
        <Button type="button" size="lg" variant="secondary" className="mt-4 w-full" onClick={saveRoutine}>{t("activity.routine.save")}</Button>
        {routineMessage && <p role="status" className="mt-2 text-[13px] leading-relaxed text-text-tertiary">{routineMessage}</p>}
      </section>

      <section aria-labelledby="recent-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <h2 id="recent-title" className="text-base font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{t("activity.recent.title")}</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-[var(--radius-lg)] bg-surface-raised p-3">
            <p className="font-mono text-lg font-semibold text-success tabular-nums">{recentStats.averageSteps > 0 ? number(recentStats.averageSteps) : t("activity.recent.none")}</p>
            <p className="mt-0.5 text-xs text-text-tertiary">{t("activity.recent.steps")}</p>
          </div>
          <div className="rounded-[var(--radius-lg)] bg-surface-raised p-3">
            <p className="font-mono text-lg font-semibold text-protein tabular-nums">{recentStats.completed}</p>
            <p className="mt-0.5 text-xs text-text-tertiary">{t("activity.recent.sessions")}</p>
          </div>
          <div className="rounded-[var(--radius-lg)] bg-surface-raised p-3">
            <p className="font-mono text-lg font-semibold text-warning tabular-nums">{caffeineAverage}</p>
            <p className="mt-0.5 text-xs text-text-tertiary">{t("activity.recent.caffeine")}</p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-text-tertiary">{t("activity.recent.note")}</p>
      </section>
    </div>
  );
}
