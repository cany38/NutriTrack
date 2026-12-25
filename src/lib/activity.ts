import type { ActivityCarryover, ActivityCheckIn, ActivityLevel, ActivityPlan, CalorieCarryover, MacroResult, WorkoutIntensity } from "./storage";
import { distributePenalty, PENALTY_FLOOR_KCAL } from "./tracking";

export const DEFAULT_ACTIVITY_PLAN: ActivityPlan = {
  stepGoal: 10000,
  workoutDays: [1, 3, 5],
  workoutMinutes: 60,
  workoutIntensity: "moderate",
};

export const DEFAULT_STEP_GOALS: Record<ActivityLevel, number> = {
  sedentary: 5000,
  light: 7000,
  moderate: 8500,
  active: 10000,
  veryActive: 12000,
};

export const WORKOUT_DAY_LIMITS: Record<ActivityLevel, { min: number; max: number }> = {
  sedentary: { min: 0, max: 2 },
  light: { min: 1, max: 3 },
  moderate: { min: 3, max: 5 },
  active: { min: 6, max: 7 },
  veryActive: { min: 6, max: 7 },
};

const DEFAULT_WORKOUT_DAYS: Record<ActivityLevel, number[]> = {
  sedentary: [],
  light: [1, 4],
  moderate: [1, 3, 5],
  active: [1, 2, 3, 4, 5, 6],
  veryActive: [0, 1, 2, 3, 4, 5, 6],
};

export function defaultActivityPlan(activityLevel: ActivityLevel): ActivityPlan {
  return {
    ...DEFAULT_ACTIVITY_PLAN,
    stepGoal: DEFAULT_STEP_GOALS[activityLevel],
    workoutDays: DEFAULT_WORKOUT_DAYS[activityLevel],
  };
}

export function activityPlanForLevel(
  activityLevel: ActivityLevel,
  savedPlan?: ActivityPlan,
): ActivityPlan {
  if (!savedPlan) return defaultActivityPlan(activityLevel);
  const limits = WORKOUT_DAY_LIMITS[activityLevel];
  const workoutDays = [...new Set(savedPlan.workoutDays)]
    .filter((day) => day >= 0 && day <= 6)
    .slice(0, limits.max);
  for (const day of DEFAULT_WORKOUT_DAYS[activityLevel]) {
    if (workoutDays.length >= limits.min) break;
    if (!workoutDays.includes(day)) workoutDays.push(day);
  }
  return {
    ...savedPlan,
    stepGoal: savedPlan.stepGoalCustomized ? savedPlan.stepGoal : DEFAULT_STEP_GOALS[activityLevel],
    workoutDays: workoutDays.sort(),
  };
}

const DAY_MS = 86400000;

function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00.000Z`);
}

export function addDays(day: string, amount: number): string {
  return new Date(dayNumber(day) + amount * DAY_MS).toISOString().slice(0, 10);
}

export function activityBalanceTargetDay(entryDay: string, currentDay: string): string {
  return addDays(entryDay < currentDay ? currentDay : entryDay, 1);
}

export function stepTargetAfterBalance(baseStepGoal: number, adjustmentSteps: number): number {
  return Math.max(0, baseStepGoal + adjustmentSteps);
}

export function getAllActivityCarryovers(profile: {
  activityCarryover?: ActivityCarryover;
  activityCarryovers?: ActivityCarryover[];
}): ActivityCarryover[] {
  if (profile.activityCarryovers && profile.activityCarryovers.length > 0) return [...profile.activityCarryovers];
  return profile.activityCarryover ? [profile.activityCarryover] : [];
}

export function getActivityCarryoverForDay(profile: {
  activityCarryover?: ActivityCarryover;
  activityCarryovers?: ActivityCarryover[];
}, day: string): number {
  return getAllActivityCarryovers(profile)
    .filter((item) => item.forDay === day)
    .reduce((sum, item) => sum + item.adjustmentKcal, 0);
}

function sortActivityCarryovers(items: ReadonlyArray<ActivityCarryover>): ActivityCarryover[] {
  return [...items].sort((a, b) =>
    a.forDay.localeCompare(b.forDay) ||
    a.sourceDay.localeCompare(b.sourceDay) ||
    a.reason.localeCompare(b.reason) ||
    a.adjustmentKcal - b.adjustmentKcal
  );
}

export function activityCarryoversEqual(
  left: ReadonlyArray<ActivityCarryover>,
  right: ReadonlyArray<ActivityCarryover>
): boolean {
  const sortedLeft = sortActivityCarryovers(left);
  const sortedRight = sortActivityCarryovers(right);
  return sortedLeft.length === sortedRight.length && sortedLeft.every((item, index) => {
    const other = sortedRight[index];
    return item.forDay === other?.forDay && item.sourceDay === other.sourceDay &&
      item.adjustmentKcal === other.adjustmentKcal && item.reason === other.reason;
  });
}

export function normalizeActivityCarryovers(params: {
  carryovers: ReadonlyArray<ActivityCarryover>;
  foodCarryovers: ReadonlyArray<CalorieCarryover>;
  today: string;
  baseTarget: number;
  floor?: number;
}): ActivityCarryover[] {
  const floor = params.floor ?? PENALTY_FLOOR_KCAL;
  const sorted = sortActivityCarryovers(params.carryovers);
  const stable = sorted.filter((item) => item.adjustmentKcal >= 0 || item.forDay < params.today);
  const pending = sorted.filter((item) => item.adjustmentKcal < 0 && item.forDay >= params.today);
  const result = [...stable];

  for (const item of pending) {
    const schedule = distributePenalty({
      penaltyKcal: item.adjustmentKcal,
      startDay: item.forDay,
      baseTarget: params.baseTarget,
      floor,
      sourceDay: item.sourceDay,
      existing: [...params.foodCarryovers, ...result],
    });
    result.push(...schedule.map((part) => ({
      forDay: part.forDay,
      sourceDay: item.sourceDay,
      adjustmentKcal: part.adjustmentKcal,
      reason: item.reason,
    })));
  }

  return sortActivityCarryovers(result);
}

/**
 * First fills the source day's remaining calorie deficit with the penalty.
 * Returns the remaining penalty that must transfer to tomorrow from today.
 * Only applies to negative adjustments (penalties). Positive rewards pass through.
 */
export function isScheduledWorkoutDay(day: string, plan: ActivityPlan): boolean {
  return plan.workoutDays.includes(new Date(`${day}T12:00:00.000Z`).getUTCDay());
}

export function averageCaffeineMg(
  checkIns: ActivityCheckIn[],
  day: string,
  windowDays = 14,
): number {
  const end = dayNumber(day);
  const start = end - (windowDays - 1) * DAY_MS;
  const total = checkIns
    .filter((item) => {
      const value = dayNumber(item.day);
      return value >= start && value <= end;
    })
    .reduce((sum, item) => sum + item.caffeineMg, 0);
  return Math.round(total / windowDays);
}

/** A logged meal only needs the day and its caffeine total to feed the caffeine panel. */
export interface CaffeineBearingEntry {
  day: string;
  totalCaffeineMg?: number;
}

/** Totals the per item caffeine estimates Gemini returned for one meal. */
export function sumItemCaffeineMg(items: ReadonlyArray<Pick<MacroResult, "caffeineMg">>): number {
  return items.reduce((sum, item) => {
    const value = item.caffeineMg;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? sum + value : sum;
  }, 0);
}

/** Caffeine that arrived through logged meals on a single day. */
export function foodCaffeineMgForDay(entries: ReadonlyArray<CaffeineBearingEntry>, day: string): number {
  return Math.round(entries.reduce((sum, entry) => (
    entry.day === day && typeof entry.totalCaffeineMg === "number" && Number.isFinite(entry.totalCaffeineMg) && entry.totalCaffeineMg > 0
      ? sum + entry.totalCaffeineMg
      : sum
  ), 0));
}

/**
 * Daily caffeine average across both sources. Meals can land on days that have no
 * activity check in at all, so entries are summed independently rather than merged
 * into the check in list.
 */
export function averageTotalCaffeineMg(
  checkIns: ReadonlyArray<ActivityCheckIn>,
  entries: ReadonlyArray<CaffeineBearingEntry>,
  day: string,
  windowDays = 14,
): number {
  const end = dayNumber(day);
  const start = end - (windowDays - 1) * DAY_MS;
  const inWindow = (value: string) => {
    const parsed = dayNumber(value);
    return parsed >= start && parsed <= end;
  };
  const manual = checkIns
    .filter((item) => inWindow(item.day))
    .reduce((sum, item) => sum + item.caffeineMg, 0);
  const food = entries
    .filter((entry) => inWindow(entry.day))
    .reduce((sum, entry) => (
      typeof entry.totalCaffeineMg === "number" && Number.isFinite(entry.totalCaffeineMg) && entry.totalCaffeineMg > 0
        ? sum + entry.totalCaffeineMg
        : sum
    ), 0);
  return Math.round((manual + food) / windowDays);
}

export function caffeineToleranceFactor(averageDailyMg: number): number {
  if (averageDailyMg <= 0) return 1;
  return Math.max(0.25, 1 / (1 + averageDailyMg / 150));
}

/**
 * Hours of raised resting burn credited to a day's caffeine. Caffeine's half life
 * in a healthy adult runs roughly four to six hours, so the elevation outlasts the
 * three hour window thermogenesis studies typically measure over. Six stays within
 * what the pharmacokinetics support without crediting a whole day of elevation.
 */
const CAFFEINE_EFFECT_HOURS = 6;

export function estimateCaffeineEffectKcal(input: {
  caffeineMg: number;
  bmrKcal: number;
  averageDailyMg: number;
}): { kcal: number; tolerancePercent: number } {
  const tolerance = caffeineToleranceFactor(input.averageDailyMg);
  const modeledMg = Math.min(Math.max(input.caffeineMg, 0), 200);
  const acuteIncrease = (modeledMg / 200) * 0.07;
  const rawKcal = (Math.max(input.bmrKcal, 0) / 24) * CAFFEINE_EFFECT_HOURS * acuteIncrease;
  return {
    kcal: Math.round(rawKcal * tolerance),
    tolerancePercent: Math.round(tolerance * 100),
  };
}

/**
 * Caffeine allowance for every day that carries caffeine, keyed by day. The extra
 * resting burn is granted back as intake room, so the daily target and the penalty
 * engine can both read the same number instead of recomputing it.
 */
export function caffeineAllowanceByDay(input: {
  checkIns: ReadonlyArray<ActivityCheckIn>;
  entries: ReadonlyArray<CaffeineBearingEntry>;
  bmrKcal: number;
}): Map<string, number> {
  const days = new Set<string>();
  for (const item of input.checkIns) {
    if (item.caffeineMg > 0) days.add(item.day);
  }
  for (const entry of input.entries) {
    if ((entry.totalCaffeineMg ?? 0) > 0) days.add(entry.day);
  }
  const result = new Map<string, number>();
  for (const day of days) {
    const manualMg = input.checkIns.find((item) => item.day === day)?.caffeineMg ?? 0;
    const totalMg = manualMg + foodCaffeineMgForDay(input.entries, day);
    if (totalMg <= 0) continue;
    const { kcal } = estimateCaffeineEffectKcal({
      caffeineMg: totalMg,
      bmrKcal: input.bmrKcal,
      averageDailyMg: averageTotalCaffeineMg(input.checkIns, input.entries, day),
    });
    if (kcal > 0) result.set(day, kcal);
  }
  return result;
}

export function estimateStepAdjustmentKcal(input: {
  steps?: number;
  stepGoal: number;
  weightKg: number;
}): number {
  if (input.steps === undefined || input.stepGoal < 0 || input.weightKg <= 0) return 0;
  const difference = input.steps - input.stepGoal;
  if (difference === 0) return 0;
  // Simple personal calorie equivalent: no threshold, no conservative halving
  const estimatedKcal = Math.abs(difference) * 0.04 * (input.weightKg / 70);
  return Math.sign(difference) * Math.round(estimatedKcal);
}

export function estimateEquivalentSteps(adjustmentKcal: number, weightKg: number): number {
  if (adjustmentKcal === 0 || weightKg <= 0) return 0;
  const kcalPerStep = 0.04 * (weightKg / 70);
  return Math.max(100, Math.round(Math.abs(adjustmentKcal) / kcalPerStep / 100) * 100);
}

export const WORKOUT_MET: Record<WorkoutIntensity, number> = {
  light: 3.5,
  moderate: 6,
  hard: 8.5,
};

export function estimateMissedWorkoutAdjustmentKcal(input: {
  weightKg: number;
  plan: ActivityPlan;
}): number {
  if (input.weightKg <= 0 || input.plan.workoutMinutes <= 0) return 0;
  const met = WORKOUT_MET[input.plan.workoutIntensity];
  const netKcal = (met - 1) * 3.5 * input.weightKg / 200 * input.plan.workoutMinutes;
  return -Math.round(netKcal);
}

export interface ActivityBalance {
  adjustmentKcal: number;
  stepAdjustmentKcal: number;
  workoutAdjustmentKcal: number;
  stepDifference: number;
  reason: "steps" | "workout" | "combined" | null;
}

export function calculateActivityBalance(input: {
  checkIn: Pick<ActivityCheckIn, "day" | "steps" | "workoutStatus">;
  plan: ActivityPlan;
  weightKg: number;
}): ActivityBalance {
  const stepAdjustmentKcal = estimateStepAdjustmentKcal({
    steps: input.checkIn.steps,
    stepGoal: input.plan.stepGoal,
    weightKg: input.weightKg,
  });
  const workoutAdjustmentKcal = isScheduledWorkoutDay(input.checkIn.day, input.plan) && input.checkIn.workoutStatus === "missed"
    ? estimateMissedWorkoutAdjustmentKcal({ weightKg: input.weightKg, plan: input.plan })
    : 0;
  const stepDifference = input.checkIn.steps === undefined ? 0 : input.checkIn.steps - input.plan.stepGoal;
  // Simple sum: every missed step and missed workout counts directly
  const adjustmentKcal = stepAdjustmentKcal + workoutAdjustmentKcal;
  const reason = stepAdjustmentKcal !== 0 && workoutAdjustmentKcal !== 0
    ? "combined"
    : workoutAdjustmentKcal !== 0
      ? "workout"
      : stepAdjustmentKcal !== 0
        ? "steps"
        : null;
  return { adjustmentKcal, stepAdjustmentKcal, workoutAdjustmentKcal, stepDifference, reason };
}

/** One named source of the balance, so the modal can show where every kcal came from. */
export interface ActivityBalanceStepSource {
  logged: number;
  goal: number;
  difference: number;
  kcalPerStep: number;
  kcal: number;
}

export interface ActivityBalanceWorkoutSource {
  minutes: number;
  intensity: WorkoutIntensity;
  met: number;
  kcal: number;
}

export interface ActivityBalanceBreakdown {
  steps: ActivityBalanceStepSource | null;
  workout: ActivityBalanceWorkoutSource | null;
  /**
   * The whole balance transfers. Room left unused on the source day used to cancel
   * a shortfall, but that read the day mid log: a check in saved before dinner
   * showed a large opening and wrote the penalty off against food not yet eaten.
   */
  rawKcal: number;
}

/**
 * Splits a balance back into the parts that produced it: the step shortfall or
 * surplus, and the missed workout.
 */
export function describeActivityBalance(input: {
  balance: ActivityBalance;
  steps?: number;
  plan: ActivityPlan;
  weightKg: number;
}): ActivityBalanceBreakdown {
  const rawKcal = input.balance.adjustmentKcal;
  return {
    steps: input.balance.stepAdjustmentKcal === 0 && input.steps === undefined
      ? null
      : {
          logged: input.steps ?? 0,
          goal: input.plan.stepGoal,
          difference: input.balance.stepDifference,
          kcalPerStep: input.weightKg > 0 ? 0.04 * (input.weightKg / 70) : 0,
          kcal: input.balance.stepAdjustmentKcal,
        },
    workout: input.balance.workoutAdjustmentKcal === 0
      ? null
      : {
          minutes: input.plan.workoutMinutes,
          intensity: input.plan.workoutIntensity,
          met: WORKOUT_MET[input.plan.workoutIntensity],
          kcal: input.balance.workoutAdjustmentKcal,
        },
    rawKcal,
  };
}
