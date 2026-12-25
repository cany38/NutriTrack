import { roundToSingleDecimal } from "./format";

export type Aggressiveness = "light" | "moderate" | "aggressive" | "extreme";
export type TrackingGoal = "lose" | "maintain" | "gain";
export type Sex = "male" | "female";

const rates: Record<TrackingGoal, Record<Aggressiveness, number>> = {
  lose: { light: 0.5, moderate: 0.75, aggressive: 1, extreme: 1.25 },
  gain: { light: 0.15, moderate: 0.25, aggressive: 0.4, extreme: 0.5 },
  maintain: { light: 0, moderate: 0, aggressive: 0, extreme: 0 },
};

export function getWeeklyRateKg(goal: TrackingGoal, aggressiveness: Aggressiveness = "moderate"): number {
  return rates[goal][aggressiveness];
}

export function calculateTargetCalories(input: { tdee: number; sex: Sex; goal: TrackingGoal; aggressiveness: Aggressiveness }): number {
  const dailyChange = getWeeklyRateKg(input.goal, input.aggressiveness) * 7700 / 7;
  const raw = input.goal === "lose" ? input.tdee - dailyChange : input.goal === "gain" ? input.tdee + dailyChange : input.tdee;
  const capped = input.goal === "gain" ? Math.min(raw, input.tdee + 500) : raw;
  return Math.round(Math.max(input.sex === "female" ? 1200 : 1500, capped));
}

export function calculateWeeklyAdherence(days: Array<{ day: string; consumedCalories: number | null }>, targetCalories: number, goal: TrackingGoal): number | null {
  if (days.length !== 7 || targetCalories <= 0) return null;
  const loggedCount = days.filter((day): day is { day: string; consumedCalories: number } => day.consumedCalories !== null).length;
  if (loggedCount < 4) return null;
  const floorFactor = goal === "lose" ? 0.8 : 1;
  const capFactor = goal === "gain" ? 1.2 : 1;
  const totalCredit = days.reduce((sum, day) => {
    const consumed = day.consumedCalories;
    if (consumed === null) return sum;
    let credit: number;
    if (goal === "lose") {
      if (consumed <= targetCalories && consumed >= targetCalories * floorFactor) credit = 1;
      else if (consumed > targetCalories) credit = Math.max(0, targetCalories / consumed);
      else credit = Math.max(0, consumed / (targetCalories * floorFactor));
    } else if (goal === "gain") {
      if (consumed >= targetCalories && consumed <= targetCalories * capFactor) credit = 1;
      else if (consumed < targetCalories) credit = Math.max(0, consumed / targetCalories);
      else credit = Math.max(0, (targetCalories * capFactor) / consumed);
    } else {
      const deviation = Math.abs(consumed - targetCalories);
      credit = Math.max(0, 1 - deviation / targetCalories);
    }
    return sum + credit;
  }, 0);
  return (totalCredit / 7) * 100;
}

function dayNumber(date: string): number { return Date.parse(`${date}T00:00:00.000Z`); }

export function calculateWeightTrend(measurements: Array<{ date: string; weightKg: number }>, windowDays?: number): number | null {
  if (measurements.length < 2) return null;
  const sorted = [...measurements].sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
  let filtered = sorted;
  if (windowDays !== undefined) {
    const latest = dayNumber(sorted[sorted.length - 1].date);
    const cutoff = latest - windowDays * 86400000;
    filtered = sorted.filter((m) => dayNumber(m.date) >= cutoff);
    if (filtered.length < 2) filtered = sorted;
  }
  const x = filtered.map((m) => dayNumber(m.date) / 86400000);
  const y = filtered.map((m) => m.weightKg);
  const xMean = x.reduce((sum, value) => sum + value, 0) / x.length;
  const yMean = y.reduce((sum, value) => sum + value, 0) / y.length;
  const denominator = x.reduce((sum, value) => sum + (value - xMean) ** 2, 0);
  if (denominator === 0) return null;
  return x.reduce((sum, value, index) => sum + (value - xMean) * (y[index] - yMean), 0) / denominator * 7;
}

export function estimateTargetDate(currentWeightKg: number, targetWeightKg: number, trendKgPerWeek: number | null, plannedRateKgPerWeek?: number, startDate = "2026-08-01"): string | null {
  const distance = targetWeightKg - currentWeightKg;
  const rate = trendKgPerWeek && Math.sign(trendKgPerWeek) === Math.sign(distance) ? trendKgPerWeek : (plannedRateKgPerWeek ? Math.sign(distance) * plannedRateKgPerWeek : trendKgPerWeek);
  if (distance === 0 || !rate || Math.sign(rate) !== Math.sign(distance)) return null;
  const weeks = Math.ceil(Math.abs(distance / rate));
  const date = new Date(dayNumber(startDate) + weeks * 7 * 86400000);
  return date.toISOString().slice(0, 10);
}

export function getMeasurementReminder(lastMeasurementDate: string | null, today: string): boolean {
  return !lastMeasurementDate || dayNumber(today) - dayNumber(lastMeasurementDate) >= 7 * 86400000;
}

export type TrendMismatchKind = "wrongDirection" | "faster" | "slower";

export function getTrendMismatchRecommendation(goal: TrackingGoal, trendKgPerWeek: number, plannedRateKgPerWeek: number, adherencePercent?: number | null): { mismatch: boolean; message?: string; kind?: TrendMismatchKind; strongAdherence?: boolean } {
  if (goal === "maintain" || plannedRateKgPerWeek <= 0) return { mismatch: false };
  const expected = goal === "lose" ? -plannedRateKgPerWeek : plannedRateKgPerWeek;
  const threshold = Math.max(0.25, Math.abs(expected) * 0.3);
  const deviation = trendKgPerWeek - expected;
  if (Math.abs(deviation) <= threshold) return { mismatch: false };
  const isFaster = goal === "lose" ? deviation < 0 : deviation > 0;
  const isWrongDirection = goal === "lose" ? trendKgPerWeek > 0 : goal === "gain" ? trendKgPerWeek < 0 : false;
  const strongAdherence = adherencePercent !== null && adherencePercent !== undefined && adherencePercent >= 80;
  let message = "";
  if (goal === "lose") {
    if (isWrongDirection) {
      message = `Your weight is trending up ${trendKgPerWeek.toFixed(2)} kg per week while your goal is to lose. ` + (strongAdherence ? "Adherence is strong, so your calorie target may be above your real TDEE. Consider a lower target." : "Check your food logging first, then review targets.");
    } else if (isFaster) {
      message = `Your trend is ${Math.abs(trendKgPerWeek).toFixed(2)} kg per week loss, faster than the planned ${plannedRateKgPerWeek} kg per week. Sustained rapid loss raises muscle loss risk. Consider raising your calorie target.`;
    } else {
      message = `Your trend is ${Math.abs(trendKgPerWeek).toFixed(2)} kg per week loss, slower than the planned ${plannedRateKgPerWeek} kg per week. ` + (strongAdherence ? "Adherence is solid, so your calorie target may be above your real TDEE. Consider a lower target." : "Check your food logging first, then review targets.");
    }
  } else if (goal === "gain") {
    if (isWrongDirection) {
      message = `Your weight is trending down ${Math.abs(trendKgPerWeek).toFixed(2)} kg per week while your goal is to gain. ` + (strongAdherence ? "Adherence is strong, so your calorie target may be below your real TDEE. Consider a higher target." : "Check your food logging first, then review targets.");
    } else if (isFaster) {
      message = `Your trend is ${trendKgPerWeek.toFixed(2)} kg per week gain, faster than the planned ${plannedRateKgPerWeek} kg per week. Extra surplus mostly becomes body fat. Consider easing the surplus.`;
    } else {
      message = `Your trend is ${trendKgPerWeek.toFixed(2)} kg per week gain, slower than the planned ${plannedRateKgPerWeek} kg per week. ` + (strongAdherence ? "Adherence is solid, so your calorie target may be below your real TDEE. Consider a higher target." : "Check your food logging first, then review targets.");
    }
  }
  const kind: TrendMismatchKind = isWrongDirection ? "wrongDirection" : isFaster ? "faster" : "slower";
  return { mismatch: true, message, kind, strongAdherence };
}

export function isFutureMeasurementDate(date: string, today: string): boolean {
  return dayNumber(date) > dayNumber(today);
}

export function getLatestMeasurement<T extends { date: string }>(measurements: T[]): T | null {
  if (measurements.length === 0) return null;
  return measurements.reduce((latest, current) => (dayNumber(current.date) > dayNumber(latest.date) ? current : latest));
}

/**
 * Grace band around the daily target. AI portion estimates carry far more error
 * than this, so a day inside the band counts as on target: no warning, no penalty.
 */
export const CALORIE_TOLERANCE_KCAL = 100;

/**
 * The band forgives a small miss outright, but it is not a standing discount:
 * once the day is past the band the whole excess counts, the first
 * CALORIE_TOLERANCE_KCAL included.
 */
export function calculateOveragePenaltyKcal(
  consumedKcal: number,
  targetKcal: number,
  toleranceKcal: number = CALORIE_TOLERANCE_KCAL,
): number {
  const excessKcal = Math.round(consumedKcal - targetKcal);
  return excessKcal > Math.max(0, toleranceKcal) ? excessKcal : 0;
}

export interface CalorieDayStatus {
  /** Absolute distance from the target, in either direction. */
  differenceKcal: number;
  isOver: boolean;
  /** Kcal that will actually be carried over. Zero inside the tolerance band. */
  penaltyKcal: number;
  isPenalized: boolean;
  /** A small miss worth explaining. A large deficit is normal progress, not a tolerated miss. */
  isWithinTolerance: boolean;
}

/** Single source of truth for how a day's intake reads against its target. */
export function calorieDayStatus(
  consumedKcal: number,
  targetKcal: number,
  toleranceKcal: number = CALORIE_TOLERANCE_KCAL,
): CalorieDayStatus {
  const differenceKcal = roundToSingleDecimal(Math.abs(targetKcal - consumedKcal));
  const penaltyKcal = calculateOveragePenaltyKcal(consumedKcal, targetKcal, toleranceKcal);
  return {
    differenceKcal,
    isOver: consumedKcal > targetKcal,
    penaltyKcal,
    isPenalized: penaltyKcal > 0,
    isWithinTolerance: differenceKcal > 0 && differenceKcal <= Math.max(0, toleranceKcal),
  };
}

export interface PenaltyCarryoverInput {
  entries: Array<{ day: string; totalCalories: number }>;
  today: string;
  baseTargetKcal: number;
  existingFoodCarryover?: { forDay: string; adjustmentKcal: number };
  existingActivityCarryover?: { forDay: string; adjustmentKcal: number };
  goal?: TrackingGoal;
}

export interface PenaltyCarryoverResult {
  forDay: string;
  sourceDay: string;
  adjustmentKcal: number;
  excessKcal: number;
}

export function resolvePenaltyCarryover(input: PenaltyCarryoverInput): PenaltyCarryoverResult | null {
  if (input.goal === "gain") return null;
  if (input.existingFoodCarryover?.forDay === input.today) return null;
  const pastDays = input.entries.filter((e) => e.day < input.today);
  if (pastDays.length === 0) return null;
  const sourceDay = pastDays.reduce((max, e) => (e.day > max ? e.day : max), pastDays[0].day);
  const consumed = pastDays.filter((e) => e.day === sourceDay).reduce((sum, e) => sum + e.totalCalories, 0);
  if (consumed <= 0) return null;
  const foodAdjust = input.existingFoodCarryover?.forDay === sourceDay ? input.existingFoodCarryover.adjustmentKcal : 0;
  const activityAdjust = input.existingActivityCarryover?.forDay === sourceDay ? input.existingActivityCarryover.adjustmentKcal : 0;
  const effectiveTarget = input.baseTargetKcal + foodAdjust + activityAdjust;
  const excess = calculateOveragePenaltyKcal(consumed, effectiveTarget);
  if (excess <= 0) return null;
  return { forDay: input.today, sourceDay, adjustmentKcal: -excess, excessKcal: excess };
}

export const PENALTY_FLOOR_KCAL = 500;

export interface CarryoverDistribution {
  forDay: string;
  adjustmentKcal: number;
  sourceDay?: string;
}

function addDaysISO(day: string, amount: number): string {
  return new Date(dayNumber(day) + amount * 86400000).toISOString().slice(0, 10);
}

export function distributePenalty(params: {
  penaltyKcal: number;
  startDay: string;
  baseTarget: number;
  floor?: number;
  sourceDay?: string;
  existing?: ReadonlyArray<CarryoverDistribution>;
}): CarryoverDistribution[] {
  const floor = params.floor ?? PENALTY_FLOOR_KCAL;
  const penalty = Math.round(Math.abs(params.penaltyKcal));
  if (penalty <= 0) return [];
  if (params.baseTarget <= floor) return [];
  const result: CarryoverDistribution[] = [];
  let remaining = penalty;
  let currentDay = params.startDay;
  const occupied = params.existing ?? [];
  while (remaining > 0) {
    const existingAdjustment = occupied
      .filter((item) => item.forDay === currentDay)
      .reduce((sum, item) => sum + item.adjustmentKcal, 0);
    const resultAdjustment = result
      .filter((item) => item.forDay === currentDay)
      .reduce((sum, item) => sum + item.adjustmentKcal, 0);
    // Cut this day as deep as the 500 kcal floor allows before moving to the
    // next. Repaying at full depth clears the debt in a day or two instead of
    // thinning it into a week of reduced targets.
    const availableReduction = Math.max(0, params.baseTarget + existingAdjustment + resultAdjustment - floor);
    const chunk = Math.min(remaining, availableReduction);
    if (chunk > 0) {
      result.push({ forDay: currentDay, adjustmentKcal: -chunk, sourceDay: params.sourceDay });
      remaining -= chunk;
    }
    if (remaining > 0) currentDay = addDaysISO(currentDay, 1);
  }
  return result;
}

export interface ReconcilePenaltyInput {
  /**
   * `baseTargetKcal` is the unpenalized target the day carried when the meal was
   * logged. A finished day is scored against it, so a later drop in the target
   * (a diet break ending, a new goal, a lower TDEE estimate) cannot turn days
   * that were on target at the time into fresh debt.
   */
  entries: Array<{ day: string; totalCalories: number; baseTargetKcal?: number }>;
  today: string;
  baseTargetKcal: number;
  existingFoodCarryovers: ReadonlyArray<CarryoverDistribution>;
  existingActivityCarryovers?: ReadonlyArray<{ forDay: string; adjustmentKcal: number }>;
  goal?: TrackingGoal;
  floor?: number;
  /** Extra intake room a day earned from caffeine. Added on top of the floored target. */
  caffeineAllowanceByDay?: ReadonlyMap<string, number>;
}

function sortCarryovers(items: ReadonlyArray<CarryoverDistribution>): CarryoverDistribution[] {
  return [...items].sort((a, b) =>
    a.forDay.localeCompare(b.forDay) ||
    (a.sourceDay ?? "").localeCompare(b.sourceDay ?? "") ||
    a.adjustmentKcal - b.adjustmentKcal
  );
}

export function carryoversEqual(
  left: ReadonlyArray<CarryoverDistribution>,
  right: ReadonlyArray<CarryoverDistribution>
): boolean {
  const sortedLeft = sortCarryovers(left);
  const sortedRight = sortCarryovers(right);
  return sortedLeft.length === sortedRight.length && sortedLeft.every((item, index) => {
    const other = sortedRight[index];
    return item.forDay === other?.forDay && item.adjustmentKcal === other.adjustmentKcal && item.sourceDay === other.sourceDay;
  });
}

export function reconcilePenaltyCarryovers(input: ReconcilePenaltyInput): CarryoverDistribution[] {
  const existing = sortCarryovers(input.existingFoodCarryovers);
  if ((input.goal ?? "maintain") === "gain") return existing;

  const floor = input.floor ?? PENALTY_FLOOR_KCAL;
  const totalsByDay = new Map<string, number>();
  const lockedTargetsByDay = new Map<string, number>();
  for (const entry of input.entries) {
    totalsByDay.set(entry.day, (totalsByDay.get(entry.day) ?? 0) + entry.totalCalories);
    const locked = entry.baseTargetKcal;
    if (typeof locked === "number" && Number.isFinite(locked) && locked > 0) {
      lockedTargetsByDay.set(entry.day, Math.max(locked, lockedTargetsByDay.get(entry.day) ?? 0));
    }
  }

  const sourceDays = new Set<string>();
  for (const day of totalsByDay.keys()) {
    if (day <= input.today) sourceDays.add(day);
  }
  for (const item of existing) {
    if (item.sourceDay && item.sourceDay <= input.today) sourceDays.add(item.sourceDay);
  }

  const stable = existing.filter((item) => {
    if (item.sourceDay) {
      return item.sourceDay > input.today || item.forDay < input.today;
    }
    if (item.adjustmentKcal >= 0) return true;
    return item.forDay < input.today;
  });
  const working = [...stable];

  for (const sourceDay of [...sourceDays].sort()) {
    const consumed = totalsByDay.get(sourceDay) ?? 0;
    // Bonuses add room, penalties must not shrink it. Counting a prior
    // penalty here turns normal eating on a penalized day into new debt,
    // which pushes the same 1000 kcal forward forever.
    const sourceFoodBonus = working
      .filter((item) => item.forDay === sourceDay && item.adjustmentKcal > 0)
      .reduce((sum, item) => sum + item.adjustmentKcal, 0);
    const sourceActivityBonus = (input.existingActivityCarryovers ?? [])
      .filter((item) => item.forDay === sourceDay && item.adjustmentKcal > 0)
      .reduce((sum, item) => sum + item.adjustmentKcal, 0);
    const sourceBaseTarget = sourceDay < input.today
      ? lockedTargetsByDay.get(sourceDay) ?? input.baseTargetKcal
      : input.baseTargetKcal;
    const sourceFoodTarget = Math.max(floor, sourceBaseTarget + sourceFoodBonus);
    const sourceCaffeineAllowance = Math.max(0, input.caffeineAllowanceByDay?.get(sourceDay) ?? 0);
    const sourceTarget = Math.max(0, sourceFoodTarget + sourceActivityBonus) + sourceCaffeineAllowance;
    const excess = calculateOveragePenaltyKcal(consumed, sourceTarget);

    if (sourceDay < input.today) {
      const alreadyApplied = existing
        .filter((item) => item.sourceDay === sourceDay && item.forDay < input.today && item.adjustmentKcal < 0)
        .reduce((sum, item) => sum + Math.abs(item.adjustmentKcal), 0);
      const remaining = Math.max(0, excess - alreadyApplied);
      if (remaining > 0) {
        const distributed = distributePenalty({
          penaltyKcal: remaining,
          startDay: input.today,
          baseTarget: input.baseTargetKcal,
          floor,
          sourceDay,
          existing: working,
        });
        working.push(...distributed);
      }
      continue;
    }

    if (excess > 0) {
      const distributed = distributePenalty({
        penaltyKcal: excess,
        startDay: addDaysISO(input.today, 1),
        baseTarget: input.baseTargetKcal,
        floor,
        sourceDay,
        existing: working,
      });
      working.push(...distributed);
    }
  }

  // Every kcal of debt is kept until it is actually repaid, so nothing is
  // forgiven for sitting in the list too long.
  return sortCarryovers(working);
}

/**
 * Keeps the per meal target snapshot current. Today and later days follow the live
 * target; a finished day keeps whatever it carried when it ended. Meals saved before
 * the snapshot existed are stamped with the live target once, which freezes the debt
 * they already produced instead of rescoring them on every later target change.
 * Returns null when nothing needs writing.
 */
export function stampEntryBaseTargets<T extends { day: string; baseTargetKcal?: number }>(
  entries: readonly T[],
  today: string,
  baseTargetKcal: number,
): T[] | null {
  const target = Math.round(baseTargetKcal);
  if (!Number.isFinite(target) || target <= 0) return null;
  let changed = false;
  const next = entries.map((entry) => {
    const needsStamp = entry.baseTargetKcal === undefined || (entry.day >= today && entry.baseTargetKcal !== target);
    if (!needsStamp) return entry;
    changed = true;
    return { ...entry, baseTargetKcal: target };
  });
  return changed ? next : null;
}

export function mergeCarryovers(
  existing: ReadonlyArray<CarryoverDistribution>,
  incoming: ReadonlyArray<CarryoverDistribution>
): CarryoverDistribution[] {
  const grouped = new Map<string, { adjustmentKcal: number; sourceDay?: string }>();
  for (const item of existing) {
    const prev = grouped.get(item.forDay);
    grouped.set(item.forDay, {
      adjustmentKcal: (prev?.adjustmentKcal ?? 0) + item.adjustmentKcal,
      sourceDay: item.sourceDay ?? prev?.sourceDay,
    });
  }
  for (const item of incoming) {
    const prev = grouped.get(item.forDay);
    grouped.set(item.forDay, {
      adjustmentKcal: (prev?.adjustmentKcal ?? 0) + item.adjustmentKcal,
      sourceDay: item.sourceDay ?? prev?.sourceDay,
    });
  }
  return [...grouped.entries()]
    .filter(([, value]) => value.adjustmentKcal !== 0)
    .map(([forDay, value]) => ({ forDay, adjustmentKcal: value.adjustmentKcal, sourceDay: value.sourceDay }))
    .sort((a, b) => a.forDay.localeCompare(b.forDay));
}

export function getAllFoodCarryovers(profile: {
  calorieCarryover?: CalorieCarryoverInput;
  calorieCarryovers?: CalorieCarryoverInput[];
}): CalorieCarryoverInput[] {
  if (profile.calorieCarryovers && profile.calorieCarryovers.length > 0) return [...profile.calorieCarryovers];
  if (profile.calorieCarryover) return [profile.calorieCarryover];
  return [];
}

export interface CalorieCarryoverInput {
  forDay: string;
  adjustmentKcal: number;
  sourceDay?: string;
}

export function getFoodCarryoverForDay(
  profile: { calorieCarryover?: CalorieCarryoverInput; calorieCarryovers?: CalorieCarryoverInput[] },
  day: string
): number {
  const all = getAllFoodCarryovers(profile);
  return all
    .filter((item) => item.forDay === day)
    .reduce((sum, item) => sum + item.adjustmentKcal, 0);
}

/**
 * A shortfall below this is noise rather than a real deficit, so offering to move
 * it is pure interruption: it asks the user to make a decision worth a few bites
 * of food.
 */
export const MIN_CARRYOVER_KCAL = 100;

/**
 * Above this a shortfall usually means a meal went unlogged rather than a day of
 * genuine under eating. Carrying it would inflate tomorrow's target on bad data,
 * so the offer stays hidden and the day stands as logged.
 */
export const MAX_CARRYOVER_KCAL = 400;

export interface CarryoverOfferInput {
  /** Carrying only makes sense forward from the day in progress. */
  isToday: boolean;
  loggedMealCount: number;
  consumedKcal: number;
  targetKcal: number;
  /** Any carryover already sitting on tomorrow; a second one would stack. */
  existingTomorrowCarryoverKcal: number;
  dismissedForDay: boolean;
}

/** Whether to offer moving today's unused calories on to tomorrow. */
export function shouldOfferCarryover(input: CarryoverOfferInput): boolean {
  if (!input.isToday || input.dismissedForDay) return false;
  if (input.loggedMealCount <= 0) return false;
  if (input.existingTomorrowCarryoverKcal !== 0) return false;
  const shortfall = input.targetKcal - input.consumedKcal;
  return shortfall >= MIN_CARRYOVER_KCAL && shortfall <= MAX_CARRYOVER_KCAL;
}
