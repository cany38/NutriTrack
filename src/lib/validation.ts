import type { ActivityCheckIn, ActivityLevel, Confidence, FoodEntry, Profile, Goal, MacroResult, WeightMeasurement } from "./storage";
import type { Aggressiveness } from "./tracking";
import { isWorkoutPreferences } from "./workout";

const activities: ActivityLevel[] = ["sedentary", "light", "moderate", "active", "veryActive"];
const goals: Goal[] = ["lose", "maintain", "gain"];
const confidences: Confidence[] = ["high", "medium", "low"];
const sexes = ["male", "female"] as const;
const aggressiveness: Aggressiveness[] = ["light", "moderate", "aggressive", "extreme"];
const workoutIntensities = ["light", "moderate", "hard"] as const;
const workoutStatuses = ["done", "missed"] as const;
const balanceChoices = ["tomorrow", "steps", "bank"] as const;
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const nonNegative = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const nonEmpty = (value: unknown, max = 200): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max;

export function isValidDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isMacro(value: unknown): value is MacroResult {
  if (!record(value)) return false;
  const caffeineOk = value.caffeineMg === undefined || nonNegative(value.caffeineMg);
  return nonEmpty(value.name, 120) && nonEmpty(value.quantity, 120) && nonNegative(value.calories) &&
    nonNegative(value.proteinG) && nonNegative(value.carbsG) && nonNegative(value.fatG) && caffeineOk &&
    confidences.includes(value.confidence as Confidence);
}

export function isProfile(value: unknown): value is Profile {
  if (!record(value) || !nonEmpty(value.id, 100) || !nonEmpty(value.name, 100) || typeof value.createdAt !== "string" || !record(value.metrics)) return false;
  const m = value.metrics;
  const dietBreakOk = value.dietBreak === undefined ||
    (record(value.dietBreak) && isValidDay(value.dietBreak.startDay) && isValidDay(value.dietBreak.endDay));
  const carryoverOk = value.calorieCarryover === undefined ||
    (record(value.calorieCarryover) && isValidDay(value.calorieCarryover.forDay) &&
      typeof value.calorieCarryover.adjustmentKcal === "number" && Number.isFinite(value.calorieCarryover.adjustmentKcal));
  const carryoversOk = value.calorieCarryovers === undefined ||
    (Array.isArray(value.calorieCarryovers) && value.calorieCarryovers.every((item) => record(item) && isValidDay((item as Record<string, unknown>).forDay) &&
      typeof (item as Record<string, unknown>).adjustmentKcal === "number" && Number.isFinite((item as Record<string, unknown>).adjustmentKcal)));
  const revisionOk = value.forecastRevision === undefined ||
    (record(value.forecastRevision) && isValidDay(value.forecastRevision.anchorDay) &&
      nonNegative(value.forecastRevision.weightKg) &&
      (value.forecastRevision.bodyFatPercent === undefined || nonNegative(value.forecastRevision.bodyFatPercent)) &&
      typeof value.forecastRevision.firstBreakAfterWeeks === "number" &&
      Number.isInteger(value.forecastRevision.firstBreakAfterWeeks) &&
      value.forecastRevision.firstBreakAfterWeeks >= 0 && value.forecastRevision.firstBreakAfterWeeks <= 8 &&
      typeof value.forecastRevision.revisedAt === "string");
  const activityPlanOk = value.activityPlan === undefined ||
    (record(value.activityPlan) && nonNegative(value.activityPlan.stepGoal) &&
      Number.isInteger(value.activityPlan.stepGoal) && Array.isArray(value.activityPlan.workoutDays) &&
      value.activityPlan.workoutDays.every((day) => typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6) &&
      new Set(value.activityPlan.workoutDays).size === value.activityPlan.workoutDays.length &&
      nonNegative(value.activityPlan.workoutMinutes) && Number.isInteger(value.activityPlan.workoutMinutes) &&
      (value.activityPlan.stepGoalCustomized === undefined || typeof value.activityPlan.stepGoalCustomized === "boolean") &&
      workoutIntensities.includes(value.activityPlan.workoutIntensity as typeof workoutIntensities[number]));
  const activityCarryoverOk = value.activityCarryover === undefined ||
    (record(value.activityCarryover) && isValidDay(value.activityCarryover.forDay) &&
      isValidDay(value.activityCarryover.sourceDay) &&
      typeof value.activityCarryover.adjustmentKcal === "number" && Number.isFinite(value.activityCarryover.adjustmentKcal) &&
      ["steps", "workout", "combined"].includes(String(value.activityCarryover.reason)));
  const activityCarryoversOk = value.activityCarryovers === undefined ||
    (Array.isArray(value.activityCarryovers) && value.activityCarryovers.every((item) =>
      record(item) && isValidDay(item.forDay) && isValidDay(item.sourceDay) &&
      typeof item.adjustmentKcal === "number" && Number.isFinite(item.adjustmentKcal) &&
      ["steps", "workout", "combined"].includes(String(item.reason))));
  const activityStepCarryoverOk = value.activityStepCarryover === undefined ||
    (record(value.activityStepCarryover) && isValidDay(value.activityStepCarryover.forDay) &&
      isValidDay(value.activityStepCarryover.sourceDay) &&
      typeof value.activityStepCarryover.adjustmentSteps === "number" &&
      Number.isInteger(value.activityStepCarryover.adjustmentSteps));
  return nonNegative(m.weightKg) && nonNegative(m.heightCm) && nonNegative(m.ageYears) && sexes.includes(m.sex as typeof sexes[number]) &&
    activities.includes(m.activityLevel as ActivityLevel) && (m.bodyFatPercent === undefined || nonNegative(m.bodyFatPercent)) &&
    (value.goal === undefined || goals.includes(value.goal as Goal)) && (value.targetCalories === undefined || nonNegative(value.targetCalories)) &&
    (value.dietAggressiveness === undefined || aggressiveness.includes(value.dietAggressiveness as Aggressiveness)) &&
    (value.targetWeightKg === undefined || nonNegative(value.targetWeightKg)) && (value.targetBodyFatPercent === undefined || nonNegative(value.targetBodyFatPercent)) &&
    dietBreakOk && carryoverOk && carryoversOk && revisionOk && activityPlanOk && activityCarryoverOk && activityCarryoversOk && activityStepCarryoverOk &&
    (value.carryoverDismissedDay === undefined || isValidDay(value.carryoverDismissedDay)) &&
    (value.forecastRevisionDismissedDay === undefined || isValidDay(value.forecastRevisionDismissedDay)) &&
    (value.avatarImageId === undefined || nonEmpty(value.avatarImageId, 100)) &&
    (value.isSample === undefined || typeof value.isSample === "boolean") &&
    (value.workoutPreferences === undefined || isWorkoutPreferences(value.workoutPreferences));
}

export function isActivityCheckIn(value: unknown): value is ActivityCheckIn {
  if (!record(value) || !nonEmpty(value.profileId, 100) || !isValidDay(value.day) ||
    !nonNegative(value.caffeineMg) || typeof value.updatedAt !== "string") return false;
  const stepsOk = value.steps === undefined || (nonNegative(value.steps) && Number.isInteger(value.steps));
  const workoutOk = value.workoutStatus === undefined || workoutStatuses.includes(value.workoutStatus as typeof workoutStatuses[number]);
  const timeOk = value.lastCaffeineTime === undefined ||
    (typeof value.lastCaffeineTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.lastCaffeineTime));
  const choiceOk = value.balanceChoice === undefined || balanceChoices.includes(value.balanceChoice as typeof balanceChoices[number]);
  return stepsOk && workoutOk && timeOk && choiceOk;
}

export function isWeightMeasurement(value: unknown): value is WeightMeasurement {
  if (!record(value) || !nonEmpty(value.profileId, 100) || !isValidDay(value.date) || !nonNegative(value.weightKg)) return false;
  return value.bodyFatPercent === undefined || nonNegative(value.bodyFatPercent);
}

export function isFoodEntry(value: unknown): value is FoodEntry {
  if (!record(value) || !nonEmpty(value.id, 100) || !nonEmpty(value.profileId, 100) || typeof value.createdAt !== "string" ||
    !isValidDay(value.day) || !nonEmpty(value.mealName, 200) || !Array.isArray(value.items) || !value.items.every(isMacro)) return false;
  const imageOk = (value.imageUrl === undefined || typeof value.imageUrl === "string") && (value.imageId === undefined || nonEmpty(value.imageId, 100));
  const notesOk = value.notes === undefined || nonEmpty(value.notes, 500);
  const caffeineOk = value.totalCaffeineMg === undefined || nonNegative(value.totalCaffeineMg);
  const baseTargetOk = value.baseTargetKcal === undefined || nonNegative(value.baseTargetKcal);
  return imageOk && notesOk && caffeineOk && baseTargetOk && nonNegative(value.totalCalories) && nonNegative(value.totalProteinG) && nonNegative(value.totalCarbsG) && nonNegative(value.totalFatG);
}

export function parseProfiles(value: unknown): Profile[] { return Array.isArray(value) ? value.filter(isProfile) : []; }
export function parseEntries(value: unknown): FoodEntry[] { return Array.isArray(value) ? value.filter(isFoodEntry) : []; }
export function parseMeasurements(value: unknown): WeightMeasurement[] { return Array.isArray(value) ? value.filter(isWeightMeasurement) : []; }
export function parseActivityCheckIns(value: unknown): ActivityCheckIn[] { return Array.isArray(value) ? value.filter(isActivityCheckIn) : []; }
