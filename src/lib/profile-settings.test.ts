import { describe, expect, it } from "vitest";
import { buildUpdatedProfile } from "./profile-settings";
import type { Profile } from "./storage";

const profile: Profile = {
  id: "p1",
  name: "Ada",
  createdAt: "2026-08-20T12:00:00.000Z",
  metrics: { weightKg: 65, heightCm: 170, ageYears: 30, sex: "female", activityLevel: "moderate" },
  goal: "lose",
};

describe("buildUpdatedProfile", () => {
  it("updates editable fields while preserving height and sex", () => {
    const result = buildUpdatedProfile(profile, {
      name: "Ada Lovelace",
      weightKg: 62,
      heightCm: 190,
      ageYears: 31,
      sex: "male",
      activityLevel: "active",
      goal: "maintain",
      targetWeightKg: 62,
      bodyFatPercent: 22,
      targetBodyFatPercent: 20,
      targetCalories: 2100,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.name).toBe("Ada Lovelace");
      expect(result.profile.metrics.heightCm).toBe(170);
      expect(result.profile.metrics.sex).toBe("female");
      expect(result.profile.metrics.weightKg).toBe(62);
      expect(result.profile.targetCalories).toBe(2100);
    }
  });

  it("rejects invalid editable numeric values", () => {
    const result = buildUpdatedProfile(profile, {
      name: "Ada",
      weightKg: 0,
      heightCm: 170,
      ageYears: 30,
      sex: "female",
      activityLevel: "moderate",
      goal: "lose",
      targetWeightKg: undefined,
      bodyFatPercent: undefined,
      targetBodyFatPercent: undefined,
      targetCalories: undefined,
    });

    expect(result).toEqual({ ok: false, error: "Weight and age must be positive numbers." });
  });

  it("rejects text that does not parse as a number instead of saving NaN", () => {
    const base = { name: "Ada", heightCm: 170, sex: "female" as const, activityLevel: "moderate" as const, goal: "lose" as const };
    expect(buildUpdatedProfile(profile, { ...base, weightKg: Number("62 kg"), ageYears: 30 }).ok).toBe(false);
    expect(buildUpdatedProfile(profile, { ...base, weightKg: 62, ageYears: Number("thirty") }).ok).toBe(false);
    expect(buildUpdatedProfile(profile, { ...base, weightKg: 62, ageYears: 30, bodyFatPercent: Number.NaN }).ok).toBe(false);
    expect(buildUpdatedProfile(profile, { ...base, weightKg: 62, ageYears: 30, targetBodyFatPercent: Number.NaN }).ok).toBe(false);
  });
});
