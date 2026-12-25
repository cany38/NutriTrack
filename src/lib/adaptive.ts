import type { DietBreak, Goal, Profile, WeightMeasurement } from "./storage";
import type { Aggressiveness } from "./tracking";
import { countDeficitWeeks, deficitPhaseStartDay } from "./forecast";

export type Confidence = "low" | "medium" | "high";
export type MuscleLossRisk = "low" | "moderate" | "elevated";

export interface DailyIntake {
  day: string;
  calories: number;
}

export interface AdaptiveInput {
  profile: Profile;
  formulaTdee: number;
  measurements: WeightMeasurement[];
  dailyIntakes: DailyIntake[];
  goal: Goal;
  aggressiveness: Aggressiveness;
  activeDietBreak?: DietBreak;
  /** The day this plan is for. May be in the future when projecting a target. */
  today: string;
  /**
   * The last day anything is actually known about. Defaults to `today`; pass the
   * real current date when `today` is a projection, so an abandoned phase is
   * judged against now rather than against the day being previewed.
   */
  asOf?: string;
}

export interface DeficitTaper {
  /**
   * Full weeks the current fat loss phase has been running. Equal to
   * `consecutiveDeficitWeeks`; both read the same phase clock.
   */
  weeksInDeficit: number;
  /** First logged day of the current phase, so the week count is checkable. */
  phaseStartDay: string | null;
  /** Share of the opening deficit still being held. 1 means untouched. */
  factor: number;
  /** kcal per day the target now sits above the opening deficit. */
  addedBackKcal: number;
  /** kcal per day the target rises after another week in the phase. Zero at the floor. */
  nextIncreaseKcal: number;
  /** The deficit has eased as far as it will; the target holds from here. */
  atFloor: boolean;
}

export interface AdaptiveResult {
  estimatedTdee: number;
  tdeeConfidence: Confidence;
  targetCalories: number;
  regularTargetCalories: number;
  targetMacros: { proteinG: number; carbsG: number; fatG: number };
  plannedWeeklyRateKg: number;
  ratePercentBodyWeight: number;
  muscleLossRisk: MuscleLossRisk;
  onDietBreak: boolean;
  dietBreakSuggested: boolean;
  dietBreakReason: string | null;
  consecutiveDeficitWeeks: number;
  deficitTaper: DeficitTaper;
  warnings: string[];
}

const KCAL_PER_KG = 7700;

/**
 * A fat loss phase gets harder the longer it runs. Maintenance drifts below what
 * the formula predicts, training quality drops, and a growing share of the loss
 * comes out of lean mass rather than fat. Holding one fixed deficit for months is
 * what costs muscle, so past a grace period the deficit is handed back a slice at
 * a time: the target climbs week by week instead of standing still, and the loss
 * continues at the slower pace the body will actually sustain.
 *
 * The grace period covers the opening weeks, where the scale drops fast on water
 * and glycogen and no adaptation has happened yet. Easing the deficit there would
 * give calories back for a slowdown that has not started.
 */
export const TAPER_GRACE_WEEKS = 2;
const TAPER_GIVEBACK_PER_WEEK = 0.04;
const MIN_RETAINED_DEFICIT = 0.6;
/**
 * How far the measured burn may sit from the formula estimate before it is
 * treated as contradictory data rather than a real metabolism.
 *
 * Measured burn is `intake - weight change`, so unlogged meals or a few kilos
 * of water read as an absurdly low burn: logging 1700 kcal while the scale
 * climbs 0.84 kg a week works out to 777 kcal a day, well under this profile's
 * 1874 kcal BMR. Blending that in collapsed the estimate from 2905 to 1117 and
 * dropped the target onto the 1500 kcal floor, and because the old guard was a
 * single absolute threshold the swing landed on one logged meal. Outside this
 * band the two inputs simply disagree, so the formula is kept.
 */
const MIN_MEASURED_TDEE_RATIO = 0.65;
const MAX_MEASURED_TDEE_RATIO = 1.5;

const MIN_TDEE_BLEND_POINTS = 3;
const MIN_LOGGING_COVERAGE = 0.5;
const DIET_BREAK_AFTER_WEEKS = 8;

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

/**
 * Share of the opening deficit still held after `weeksInDeficit` weeks. Full for
 * the grace period, then eased a fixed slice per week down to the floor, which
 * keeps the plan a deficit rather than letting it decay into maintenance.
 */
export function deficitTaperFactor(weeksInDeficit: number): number {
  const eased = 1 - TAPER_GIVEBACK_PER_WEEK * Math.max(0, weeksInDeficit - TAPER_GRACE_WEEKS);
  return Math.min(1, Math.max(MIN_RETAINED_DEFICIT, eased));
}

function daysBetween(a: string, b: string): number {
  return Math.round((dayNumber(b) - dayNumber(a)) / 86400000);
}

export function profileWithLatestMeasurement(profile: Profile, measurements: WeightMeasurement[]): Profile {
  if (measurements.length === 0) return profile;
  const sorted = [...measurements].sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
  const latestWeight = sorted[sorted.length - 1];
  const latestBodyFat = [...sorted].reverse().find((measurement) => measurement.bodyFatPercent !== undefined);
  return {
    ...profile,
    metrics: {
      ...profile.metrics,
      weightKg: latestWeight.weightKg,
      bodyFatPercent: latestBodyFat?.bodyFatPercent ?? profile.metrics.bodyFatPercent,
    },
  };
}

export function calculateWeightTrendKgPerWeek(
  measurements: WeightMeasurement[],
): number | null {
  if (measurements.length < 2) return null;
  const sorted = [...measurements].sort(
    (a, b) => dayNumber(a.date) - dayNumber(b.date),
  );
  const x = sorted.map((m) => dayNumber(m.date) / 86400000);
  const y = sorted.map((m) => m.weightKg);
  const xMean = x.reduce((s, v) => s + v, 0) / x.length;
  const yMean = y.reduce((s, v) => s + v, 0) / y.length;
  const denominator = x.reduce((s, v) => s + (v - xMean) ** 2, 0);
  if (denominator === 0) return null;
  const slope =
    x.reduce((s, v, i) => s + (v - xMean) * (y[i] - yMean), 0) / denominator;
  return slope * 7;
}

function trendWindowDays(measurements: WeightMeasurement[]): number {
  if (measurements.length < 2) return 0;
  const sorted = [...measurements].sort(
    (a, b) => dayNumber(a.date) - dayNumber(b.date),
  );
  return daysBetween(sorted[0].date, sorted[sorted.length - 1].date);
}

function averageIntakeInWindow(
  dailyIntakes: DailyIntake[],
  measurements: WeightMeasurement[],
): { avg: number; loggedDays: number; windowDays: number } {
  const windowDays = trendWindowDays(measurements);
  if (windowDays <= 0) return { avg: 0, loggedDays: 0, windowDays: 0 };
  const sorted = [...measurements].sort(
    (a, b) => dayNumber(a.date) - dayNumber(b.date),
  );
  const start = dayNumber(sorted[0].date);
  const end = dayNumber(sorted[sorted.length - 1].date);
  const inWindow = dailyIntakes.filter((d) => {
    const t = dayNumber(d.day);
    return t >= start && t <= end && d.calories > 0;
  });
  if (inWindow.length === 0) return { avg: 0, loggedDays: 0, windowDays };
  const avg =
    inWindow.reduce((s, d) => s + d.calories, 0) / inWindow.length;
  return { avg, loggedDays: inWindow.length, windowDays };
}

export function estimateMeasuredTdee(
  trendKgPerWeek: number,
  avgDailyIntake: number,
): number {
  const dailyChangeKg = trendKgPerWeek / 7;
  return avgDailyIntake - dailyChangeKg * KCAL_PER_KG;
}

function blendAlpha(
  measurementCount: number,
  windowDays: number,
  loggedDays: number,
): number {
  if (measurementCount < MIN_TDEE_BLEND_POINTS || windowDays < 14 || loggedDays / Math.max(windowDays + 1, 1) < MIN_LOGGING_COVERAGE) return 0;
  const measurementScore = Math.min(measurementCount / 6, 1);
  const spanScore = Math.min(windowDays / 28, 1);
  const loggingScore = Math.min(loggedDays / Math.max(windowDays, 1), 1);
  return Math.min(0.85, 0.4 * measurementScore + 0.3 * spanScore + 0.3 * loggingScore);
}

function confidenceFromAlpha(alpha: number): Confidence {
  if (alpha >= 0.55) return "high";
  if (alpha > 0) return "medium";
  return "low";
}

function maxSafeDeficitPct(goal: Goal, aggressiveness: Aggressiveness): number {
  if (goal === "gain") return 0;
  if (goal === "maintain") return 0;
  if (aggressiveness === "light") return 0.15;
  if (aggressiveness === "moderate") return 0.2;
  if (aggressiveness === "aggressive") return 0.30;
  return 0.40;
}

function plannedRateKgPerWeek(
  goal: Goal,
  aggressiveness: Aggressiveness,
  estimatedTdee: number,
  weightKg?: number,
  bodyFatPercent?: number,
): number {
  if (goal === "maintain") return 0;
  if (goal === "gain") return plannedRateKgForGain(aggressiveness);
  if (aggressiveness === "extreme") {
    const w = weightKg ?? 70;
    const bf = bodyFatPercent;
    const lowRiskMax = bf !== undefined && bf < 12 ? w * 0.005 : w * 0.0075;
    const moderateRiskMax = w * 0.01;
    const desired = Math.min(1.25, moderateRiskMax);
    const achievable = (maxSafeDeficitPct(goal, aggressiveness) * estimatedTdee * 7) / KCAL_PER_KG;
    const lowRiskAchievable = Math.min(desired, achievable, moderateRiskMax);
    if (lowRiskAchievable > lowRiskMax) {
      return Math.min(lowRiskAchievable, moderateRiskMax);
    }
    return lowRiskAchievable;
  }
  const desired =
    aggressiveness === "light" ? 0.5 : aggressiveness === "moderate" ? 0.75 : 1;
  const achievable =
    (maxSafeDeficitPct(goal, aggressiveness) * estimatedTdee * 7) / KCAL_PER_KG;
  return Math.min(desired, achievable);
}

function muscleLossRiskFrom(
  ratePercentBodyWeight: number,
  bodyFatPercent: number | undefined,
): MuscleLossRisk {
  if (ratePercentBodyWeight > 1.0) return "elevated";
  if (ratePercentBodyWeight > 0.75) return "moderate";
  if (bodyFatPercent !== undefined && bodyFatPercent < 12 && ratePercentBodyWeight > 0.5) {
    return "moderate";
  }
  return "low";
}

function proteinTargetG(
  weightKg: number,
  bodyFatPercent: number | undefined,
  deficitPct: number,
): number {
  const leanMass =
    bodyFatPercent !== undefined && bodyFatPercent > 0 && bodyFatPercent < 100
      ? weightKg * (1 - bodyFatPercent / 100)
      : weightKg * 0.8;
  const basePerKgLean = 2.2;
  const deficitBoost = Math.min(deficitPct / 0.25, 1) * 0.4;
  return Math.round(leanMass * (basePerKgLean + deficitBoost));
}

function isOnDietBreak(breakInfo: DietBreak | undefined, today: string): boolean {
  if (!breakInfo) return false;
  const t = dayNumber(today);
  return t >= dayNumber(breakInfo.startDay) && t <= dayNumber(breakInfo.endDay);
}

export function calculateAdaptivePlan(input: AdaptiveInput): AdaptiveResult {
  const {
    profile,
    formulaTdee,
    measurements,
    dailyIntakes,
    goal,
    aggressiveness,
    activeDietBreak,
    today,
    asOf,
  } = input;

  const effectiveProfile = profileWithLatestMeasurement(profile, measurements);
  const weightKg = effectiveProfile.metrics.weightKg;
  const bodyFatPercent = effectiveProfile.metrics.bodyFatPercent;
  const warnings: string[] = [];

  const trend = calculateWeightTrendKgPerWeek(measurements);
  const { avg, loggedDays, windowDays } = averageIntakeInWindow(
    dailyIntakes,
    measurements,
  );

  let estimatedTdee = formulaTdee;
  let alpha = 0;
  let measuredDisagrees = false;
  if (trend !== null && avg > 0) {
    const measured = estimateMeasuredTdee(trend, avg);
    if (
      measured > 800 &&
      measured < 6000 &&
      measured >= formulaTdee * MIN_MEASURED_TDEE_RATIO &&
      measured <= formulaTdee * MAX_MEASURED_TDEE_RATIO
    ) {
      alpha = blendAlpha(measurements.length, windowDays, loggedDays);
      estimatedTdee = alpha * measured + (1 - alpha) * formulaTdee;
    } else {
      measuredDisagrees = true;
    }
  }
  estimatedTdee = Math.round(estimatedTdee);
  const tdeeConfidence = confidenceFromAlpha(alpha);

  const onDietBreak = isOnDietBreak(activeDietBreak, today);

  const requestedWeeklyRateKg = plannedRateKgPerWeek(goal, aggressiveness, estimatedTdee, weightKg, bodyFatPercent);
  const dailyAdjustment = (requestedWeeklyRateKg * KCAL_PER_KG) / 7;
  const sexFloor = effectiveProfile.metrics.sex === "female" ? 1200 : 1500;
  const bmrFloor = estimatedTdee * 0.6;
  const withFloors = (calories: number) => Math.round(Math.max(sexFloor, bmrFloor, calories));

  const openingDeficit =
    goal === "lose"
      ? Math.min(dailyAdjustment, estimatedTdee * maxSafeDeficitPct(goal, aggressiveness))
      : 0;
  /** Where the target lands after `weeks` of unbroken deficit, floors included. */
  const loseTargetAfterWeeks = (weeks: number) =>
    withFloors(estimatedTdee - openingDeficit * deficitTaperFactor(weeks));

  // A finished diet break is the reset for diet fatigue, so the phase restarts
  // from the day after it ended rather than from the first day ever logged.
  const phaseNotBefore =
    activeDietBreak && dayNumber(activeDietBreak.endDay) < dayNumber(today)
      ? new Date(dayNumber(activeDietBreak.endDay) + 86400000).toISOString().slice(0, 10)
      : undefined;
  const phaseOptions = { notBefore: phaseNotBefore, asOf };
  const phaseStartDay =
    goal === "lose" && !onDietBreak ? deficitPhaseStartDay(dailyIntakes, today, phaseOptions) : null;
  const weeksInDeficit =
    goal === "lose" && !onDietBreak ? countDeficitWeeks(dailyIntakes, today, phaseOptions) : 0;

  let regularTargetCalories: number;
  if (goal === "lose") {
    regularTargetCalories = loseTargetAfterWeeks(weeksInDeficit);
  } else if (goal === "gain") {
    regularTargetCalories = withFloors(estimatedTdee + Math.min(dailyAdjustment, 350));
  } else {
    regularTargetCalories = withFloors(estimatedTdee);
  }

  const taperFactor = goal === "lose" ? deficitTaperFactor(weeksInDeficit) : 1;
  const deficitTaper: DeficitTaper = {
    weeksInDeficit,
    phaseStartDay,
    factor: Math.round(taperFactor * 100) / 100,
    addedBackKcal: goal === "lose" ? regularTargetCalories - loseTargetAfterWeeks(0) : 0,
    nextIncreaseKcal:
      goal === "lose"
        ? Math.max(0, loseTargetAfterWeeks(weeksInDeficit + 1) - regularTargetCalories)
        : 0,
    atFloor: goal === "lose" && taperFactor <= MIN_RETAINED_DEFICIT,
  };

  const effectiveWeeklyRateKg = goal === "lose"
    ? Math.max(0, (estimatedTdee - regularTargetCalories) * 7 / KCAL_PER_KG)
    : goal === "gain"
      ? Math.max(0, (regularTargetCalories - estimatedTdee) * 7 / KCAL_PER_KG)
      : 0;

  // How long the phase has run is the whole story for a break, the same way the
  // forecast schedules its breaks: on calendar weeks, not on logging quality.
  const consecutiveDeficitWeeks = weeksInDeficit;

  let dietBreakSuggested = false;
  let dietBreakReason: string | null = null;
  if (!onDietBreak && goal === "lose") {
    if (consecutiveDeficitWeeks >= DIET_BREAK_AFTER_WEEKS) {
      dietBreakSuggested = true;
      dietBreakReason = `Your deficit has been running for ${consecutiveDeficitWeeks} weeks. Consider a 1 to 2 week maintenance period before continuing.`;
    }
  }

  if (onDietBreak) {
    const targetCalories = estimatedTdee;
    const proteinG = proteinTargetG(weightKg, bodyFatPercent, 0);
    const fatG = Math.round((targetCalories * 0.28) / 9);
    const carbsG = Math.max(
      0,
      Math.round((targetCalories - proteinG * 4 - fatG * 9) / 4),
    );
    return {
      estimatedTdee,
      tdeeConfidence,
      targetCalories,
      regularTargetCalories,
      targetMacros: { proteinG, carbsG, fatG },
      plannedWeeklyRateKg: 0,
      ratePercentBodyWeight: 0,
      muscleLossRisk: "low",
      onDietBreak: true,
      dietBreakSuggested: false,
      dietBreakReason: null,
      consecutiveDeficitWeeks,
      deficitTaper,
      warnings: [
        "Diet break active: eating at maintenance is intentional, not a setback.",
      ],
    };
  }

  const ratePercentBodyWeight =
    weightKg > 0 ? (effectiveWeeklyRateKg / weightKg) * 100 : 0;

  const muscleLossRisk = goal === "lose" ? muscleLossRiskFrom(ratePercentBodyWeight, bodyFatPercent) : "low";
  if (muscleLossRisk !== "low") {
    warnings.push(
      muscleLossRisk === "elevated"
        ? "Pace is high relative to your body weight and leanness, which raises muscle loss risk. Consider a lighter pace or a diet break."
        : "Pace is above 0.75% of body weight per week. Keep protein high and consider strength training to protect muscle.",
    );
  }

  const targetCalories = regularTargetCalories;

  const deficitPct =
    goal === "lose" && estimatedTdee > 0
      ? (estimatedTdee - targetCalories) / estimatedTdee
      : 0;

  const proteinG = proteinTargetG(weightKg, bodyFatPercent, deficitPct);
  const fatPct = goal === "lose" ? 0.25 : 0.28;
  const fatG = Math.round((targetCalories * fatPct) / 9);
  const carbsG = Math.max(
    0,
    Math.round((targetCalories - proteinG * 4 - fatG * 9) / 4),
  );

  if (tdeeConfidence === "low" && goal === "lose") {
    warnings.push(
      measuredDisagrees
        ? "Your logged intake and your weight trend do not add up, usually unlogged meals or water weight. Your target stays on the formula estimate until they agree."
        : "Not enough logged data yet to personalize your target. Log meals and weigh in weekly to unlock adaptive adjustments.",
    );
  }

  return {
    estimatedTdee,
    tdeeConfidence,
    targetCalories,
    regularTargetCalories,
    targetMacros: { proteinG, carbsG, fatG },
    plannedWeeklyRateKg: Math.round(effectiveWeeklyRateKg * 100) / 100,
    ratePercentBodyWeight: Math.round(ratePercentBodyWeight * 100) / 100,
    muscleLossRisk,
    onDietBreak: false,
    dietBreakSuggested,
    dietBreakReason,
    consecutiveDeficitWeeks,
    deficitTaper,
    warnings,
  };
}

function plannedRateKgForGain(aggressiveness: Aggressiveness): number {
  if (aggressiveness === "light") return 0.15;
  if (aggressiveness === "moderate") return 0.25;
  if (aggressiveness === "aggressive") return 0.4;
  return 0.5;
}

export function suggestDietBreakRange(today: string, weeks = 1): DietBreak {
  const start = dayNumber(today);
  const end = start + weeks * 7 * 86400000 - 86400000;
  return {
    startDay: new Date(start).toISOString().slice(0, 10),
    endDay: new Date(end).toISOString().slice(0, 10),
  };
}
