import { describe, expect, it } from "vitest";
import type { ActivityPlan, Profile } from "@/lib/storage";
import { DEFAULT_WORKOUT_PREFERENCES } from "@/lib/workout";
import { buildWorkoutRecommendationBody } from "./WorkoutRecommendationPanel";

const profile: Profile = {
  id: "private-profile-id",
  name: "Private profile name",
  createdAt: "2026-08-24T08:00:00.000Z",
  goal: "lose",
  metrics: {
    ageYears: 31,
    sex: "male",
    weightKg: 82,
    heightCm: 178,
    bodyFatPercent: 19,
    activityLevel: "moderate",
  },
};

const routine: ActivityPlan = {
  stepGoal: 8500,
  workoutDays: [1, 3, 5],
  workoutMinutes: 60,
  workoutIntensity: "moderate",
};

describe("workout recommendation request", () => {
  it("includes useful profile context without sending profile identity", () => {
    const body = buildWorkoutRecommendationBody({
      profile,
      day: "2026-08-24",
      preferences: { ...DEFAULT_WORKOUT_PREFERENCES, trainingType: "strength", readiness: "high" },
      scheduledWorkout: true,
      routine,
      excludedModels: ["gemini-3.7-flash"],
    });

    expect(body.profile).toMatchObject({ ageYears: 31, goal: "lose", routine: { scheduledForDay: true, usualMinutes: 60 } });
    expect(body.preferences).toMatchObject({ trainingType: "strength", readiness: "high" });
    expect(body.excludedModels).toEqual(["gemini-3.7-flash"]);
    expect(JSON.stringify(body)).not.toContain(profile.name);
    expect(JSON.stringify(body)).not.toContain(profile.id);
  });
});
