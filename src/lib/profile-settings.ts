import type { ActivityLevel, Goal, Profile } from "./storage";
import type { Aggressiveness } from "./tracking";

export interface ProfileSettingsValues {
  name: string;
  weightKg: number;
  heightCm: number;
  ageYears: number;
  bodyFatPercent?: number;
  sex: "male" | "female";
  activityLevel: ActivityLevel;
  goal: Goal;
  dietAggressiveness?: Aggressiveness;
  targetWeightKg?: number;
  targetBodyFatPercent?: number;
  targetCalories?: number;
}

type ProfileUpdateResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

export function buildUpdatedProfile(profile: Profile, values: ProfileSettingsValues): ProfileUpdateResult {
  // NaN slips past every `<= 0` check and is stored as null, which makes the
  // profile fail validation on the next read and drop out of the list.
  const positive = (value: number) => Number.isFinite(value) && value > 0;
  const outside = (value: number | undefined, min: number, max: number) =>
    value !== undefined && (!Number.isFinite(value) || value < min || value > max);
  if (!values.name.trim()) return { ok: false, error: "Please enter a profile name." };
  if (!positive(values.weightKg) || !positive(values.ageYears)) {
    return { ok: false, error: "Weight and age must be positive numbers." };
  }
  if (values.bodyFatPercent !== undefined && (!Number.isFinite(values.bodyFatPercent) || values.bodyFatPercent <= 0 || values.bodyFatPercent > 70)) {
    return { ok: false, error: "Body fat % must be between 1 and 70." };
  }
  if (values.targetWeightKg !== undefined && !positive(values.targetWeightKg)) {
    return { ok: false, error: "Target weight must be a positive number." };
  }
  if (outside(values.targetBodyFatPercent, 5, 30)) {
    return { ok: false, error: "Target body fat % must be between 5 and 30." };
  }
  if (values.targetCalories !== undefined && !positive(values.targetCalories)) {
    return { ok: false, error: "Daily calorie target must be a positive number." };
  }

  const forecastInputsChanged = values.goal !== (profile.goal ?? "maintain") ||
    values.targetWeightKg !== profile.targetWeightKg ||
    values.targetBodyFatPercent !== profile.targetBodyFatPercent ||
    values.dietAggressiveness !== profile.dietAggressiveness;

  return {
    ok: true,
    profile: {
      ...profile,
      name: values.name.trim(),
      metrics: {
        ...profile.metrics,
        weightKg: values.weightKg,
        ageYears: values.ageYears,
        bodyFatPercent: values.bodyFatPercent,
        activityLevel: values.activityLevel,
      },
      goal: values.goal,
      dietAggressiveness: values.dietAggressiveness,
      targetWeightKg: values.targetWeightKg,
      targetBodyFatPercent: values.targetBodyFatPercent,
      targetCalories: values.targetCalories,
      forecastRevision: forecastInputsChanged ? undefined : profile.forecastRevision,
      forecastRevisionDismissedDay: forecastInputsChanged ? undefined : profile.forecastRevisionDismissedDay,
    },
  };
}
