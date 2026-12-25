import { describe, expect, it } from "vitest";
import { isActivityCheckIn, isFoodEntry, isProfile, isValidDay, parseEntries, parseMeasurements, parseProfiles } from "./validation";

const profile = {
  id: "p1",
  name: "Ada",
  createdAt: "2026-08-20T12:00:00.000Z",
  metrics: {
    weightKg: 65,
    heightCm: 170,
    ageYears: 30,
    sex: "female",
    activityLevel: "moderate",
  },
  goal: "maintain",
};

const entry = {
  id: "e1",
  profileId: "p1",
  createdAt: "2026-08-20T12:00:00.000Z",
  day: "2026-08-20",
  mealName: "Lunch",
  imageUrl: "data:image/png;base64,QQ==",
  imageId: "e1",
  items: [{
    name: "Soup",
    quantity: "1 bowl",
    calories: 120,
    proteinG: 4,
    carbsG: 20,
    fatG: 3,
    confidence: "high",
  }],
  totalCalories: 120,
  totalProteinG: 4,
  totalCarbsG: 20,
  totalFatG: 3,
};

describe("domain validation", () => {
  it("accepts complete profiles and entries including migration image fields", () => {
    expect(isProfile(profile)).toBe(true);
    expect(isProfile({ ...profile, isSample: true })).toBe(true);
    expect(isProfile({ ...profile, isSample: "yes" })).toBe(false);
    expect(isFoodEntry(entry)).toBe(true);
    expect(isFoodEntry({ ...entry, notes: "Sauce served on the side." })).toBe(true);
  });

  it("accepts optional diet targets and validated measurement arrays", () => {
    expect(isProfile({ ...profile, dietAggressiveness: "aggressive", targetWeightKg: 60, targetBodyFatPercent: 22 })).toBe(true);
    expect(parseMeasurements([{ profileId: "p1", date: "2026-08-20", weightKg: 65 }])).toEqual([{ profileId: "p1", date: "2026-08-20", weightKg: 65 }]);
    expect(parseProfiles([{ ...profile, dietAggressiveness: "extreme" }])).toEqual([{ ...profile, dietAggressiveness: "extreme" }]);
    expect(parseMeasurements([{ profileId: "p1", date: "bad", weightKg: 65 }])).toEqual([]);
    expect(isProfile({ ...profile, forecastRevision: { anchorDay: "2026-08-20", weightKg: 64, firstBreakAfterWeeks: 3, revisedAt: "2026-08-20T12:00:00.000Z" } })).toBe(true);
    expect(isProfile({ ...profile, activityPlan: { stepGoal: 10000, workoutDays: [1, 3, 5], workoutMinutes: 60, workoutIntensity: "moderate" } })).toBe(true);
    expect(isProfile({ ...profile, activityStepCarryover: { forDay: "2026-08-21", sourceDay: "2026-08-20", adjustmentSteps: 4000 } })).toBe(true);
    expect(isProfile({ ...profile, activityCarryovers: [{ forDay: "2026-08-21", sourceDay: "2026-08-20", adjustmentKcal: -300, reason: "steps" }] })).toBe(true);
    expect(isActivityCheckIn({ profileId: "p1", day: "2026-08-20", steps: 12000, caffeineMg: 160, lastCaffeineTime: "15:30", workoutStatus: "done", updatedAt: "2026-08-20T15:30:00.000Z" })).toBe(true);
    expect(isActivityCheckIn({ profileId: "p1", day: "2026-08-20", steps: 12000, caffeineMg: 0, balanceChoice: "steps", updatedAt: "2026-08-20T15:30:00.000Z" })).toBe(true);
  });

  it("accepts valid workout preferences while keeping them optional for old profiles", () => {
    expect(isProfile(profile)).toBe(true);
    expect(isProfile({
      ...profile,
      workoutPreferences: {
        location: "home",
        trainingType: "strength",
        experience: "beginner",
        durationMinutes: 45,
        intensity: "moderate",
        focusAreas: ["fullBody"],
        equipment: ["dumbbells", "resistanceBands"],
        readiness: "normal",
        limitations: "",
        notes: "Prefer quiet exercises.",
      },
    })).toBe(true);
  });

  it("rejects invalid workout preference values", () => {
    const preferences = {
      location: "home",
      trainingType: "strength",
      experience: "beginner",
      durationMinutes: 45,
      intensity: "moderate",
      focusAreas: ["fullBody"],
      equipment: ["dumbbells"],
      readiness: "normal",
      limitations: "",
      notes: "",
    };
    expect(isProfile({ ...profile, workoutPreferences: { ...preferences, location: "anywhere" } })).toBe(false);
    expect(isProfile({ ...profile, workoutPreferences: { ...preferences, durationMinutes: 0 } })).toBe(false);
    expect(isProfile({ ...profile, workoutPreferences: { ...preferences, equipment: ["teleporter"] } })).toBe(false);
    expect(isProfile({ ...profile, workoutPreferences: { ...preferences, equipment: ["dumbbells", "dumbbells"] } })).toBe(false);
  });

  it("rejects unsupported enums, invalid nested items, and negative or non-finite nutrition", () => {
    expect(isProfile({ ...profile, metrics: { ...profile.metrics, activityLevel: "sometimes" } })).toBe(false);
    expect(isFoodEntry({ ...entry, items: [{ ...entry.items[0], confidence: "certain" }] })).toBe(false);
    expect(isFoodEntry({ ...entry, totalCalories: -1 })).toBe(false);
    expect(isFoodEntry({ ...entry, totalCalories: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isFoodEntry({ ...entry, notes: "" })).toBe(false);
    expect(isFoodEntry({ ...entry, notes: "x".repeat(501) })).toBe(false);
  });

  it("validates real YYYY-MM-DD calendar days", () => {
    expect(isValidDay("2024-02-29")).toBe(true);
    expect(isValidDay("2026-02-29")).toBe(false);
    expect(isValidDay("20-08-2026")).toBe(false);
  });

  it("returns empty arrays for invalid top-level values and filters invalid records", () => {
    expect(parseProfiles({ profile })).toEqual([]);
    expect(parseEntries(null)).toEqual([]);
    expect(parseProfiles([profile, { ...profile, id: "" }])).toEqual([profile]);
    expect(parseEntries([entry, { ...entry, day: "2026-13-40" }])).toEqual([entry]);
  });
});

describe("caffeine persistence", () => {
  const withCaffeine = {
    ...entry,
    items: [{ ...entry.items[0], caffeineMg: 95 }],
    totalCaffeineMg: 95,
  };

  it("round trips meal caffeine through the stored entry", () => {
    expect(isFoodEntry(withCaffeine)).toBe(true);
    expect(parseEntries([withCaffeine])).toEqual([withCaffeine]);
  });

  it("keeps entries saved before caffeine tracking existed", () => {
    expect(isFoodEntry(entry)).toBe(true);
    expect(isFoodEntry({ ...withCaffeine, totalCaffeineMg: 0 })).toBe(true);
  });

  it("rejects corrupt caffeine values so they never reach the daily total", () => {
    expect(isFoodEntry({ ...withCaffeine, totalCaffeineMg: -1 })).toBe(false);
    expect(isFoodEntry({ ...withCaffeine, totalCaffeineMg: Number.NaN })).toBe(false);
    expect(isFoodEntry({ ...withCaffeine, totalCaffeineMg: "95" })).toBe(false);
    expect(isFoodEntry({ ...withCaffeine, items: [{ ...entry.items[0], caffeineMg: -5 }] })).toBe(false);
  });
});
