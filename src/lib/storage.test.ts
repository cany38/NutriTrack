import { beforeEach, describe, expect, it } from "vitest";
import type { ImageRepository } from "./db";
import type { SavedRecipeRecommendation } from "./recipe";
import type { SavedWorkoutRecommendation } from "./workout";

class FakeStorage implements Storage {
  values = new Map<string, string>();
  length = 0;
  clear() { this.values.clear(); this.length = 0; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); this.length = this.values.size; }
  setItem(key: string, value: string) { this.values.set(key, value); this.length = this.values.size; }
}

const entry = {
  id: "e1", profileId: "p1", createdAt: "2026-08-20T12:00:00.000Z", day: "2026-08-20",
  mealName: "Meal", imageId: "e1", items: [], totalCalories: 0, totalProteinG: 0,
  totalCarbsG: 0, totalFatG: 0,
};

describe("safe meal persistence", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: new FakeStorage(), configurable: true });
  });

  it("writes the image before metadata", async () => {
    const order: string[] = [];
    const repository: ImageRepository = {
      put: async () => { order.push("image"); }, get: async () => null, delete: async () => undefined,
    };
    const originalSetItem = localStorage.setItem.bind(localStorage);
    localStorage.setItem = (key, value) => { order.push("metadata"); originalSetItem(key, value); };
    const { saveEntryWithImage } = await import("./storage");
    await saveEntryWithImage(entry, new Blob(["x"]), repository);
    expect(order).toEqual(["image", "metadata"]);
  });

  it("does not write metadata when the image fails", async () => {
    const repository: ImageRepository = {
      put: async () => { throw new Error("image failed"); }, get: async () => null, delete: async () => undefined,
    };
    const { saveEntryWithImage } = await import("./storage");
    await expect(saveEntryWithImage(entry, new Blob(["x"]), repository)).rejects.toMatchObject({ code: "write-failed" });
    expect(localStorage.getItem("ht:entries:p1")).toBeNull();
  });

  it("rolls back a newly written image when metadata fails", async () => {
    const deleted: string[] = [];
    const repository: ImageRepository = {
      put: async () => undefined, get: async () => null, delete: async (id) => { deleted.push(id); },
    };
    localStorage.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    const { saveEntryWithImage } = await import("./storage");
    await expect(saveEntryWithImage(entry, new Blob(["x"]), repository)).rejects.toMatchObject({ code: "quota" });
    expect(deleted).toEqual(["e1"]);
  });

  it("stores measurements by profile and preserves old-profile defaults", async () => {
    const { listProfiles, saveProfiles, saveMeasurements, listMeasurements } = await import("./storage");
    saveProfiles([{ id: "p1", name: "Ada", createdAt: "2026-08-20T12:00:00.000Z", metrics: {
      weightKg: 65, heightCm: 170, ageYears: 30, sex: "female", activityLevel: "moderate",
    } }]);
    expect(listProfiles()[0].dietAggressiveness).toBeUndefined();
    saveMeasurements("p1", [{ profileId: "p1", date: "2026-08-20", weightKg: 65 }]);
    expect(listMeasurements("p1")).toEqual([{ profileId: "p1", date: "2026-08-20", weightKg: 65 }]);
  });

  it("keeps Gemini keys separate for each local profile", async () => {
    const { getGeminiApiKey, setGeminiApiKey } = await import("./storage");
    setGeminiApiKey("p1", "key-one");
    setGeminiApiKey("p2", "key-two");
    expect(getGeminiApiKey("p1")).toBe("key-one");
    expect(getGeminiApiKey("p2")).toBe("key-two");
  });

  it("stores daily activity separately for each profile", async () => {
    const { listActivityCheckIns, saveActivityCheckIns } = await import("./storage");
    const activity = [{
      profileId: "p1", day: "2026-08-20", steps: 12000, workoutStatus: "done" as const,
      caffeineMg: 160, lastCaffeineTime: "15:30", updatedAt: "2026-08-20T15:30:00.000Z",
    }];
    saveActivityCheckIns("p1", activity);
    expect(listActivityCheckIns("p1")).toEqual(activity);
    expect(listActivityCheckIns("p2")).toEqual([]);
  });

  it("tracks independent daily model allowances and zeroes unavailable models", async () => {
    const { getGeminiDailyScanUsage, recordGeminiModelAttempts } = await import("./storage");
    recordGeminiModelAttempts("quota-p1", ["gemini-3.7-flash", "gemini-3.6-flash"], [], "2026-08-22");
    let usage = getGeminiDailyScanUsage("quota-p1", "2026-08-22");
    expect(usage.counts["gemini-3.7-flash"]).toBe(1);
    expect(usage.counts["gemini-3.6-flash"]).toBe(1);
    expect(usage.counts["gemini-3.5-flash"]).toBe(0);

    recordGeminiModelAttempts("quota-p1", ["gemini-3.7-flash"], ["gemini-3.7-flash"], "2026-08-22");
    usage = getGeminiDailyScanUsage("quota-p1", "2026-08-22");
    expect(usage.counts["gemini-3.7-flash"]).toBe(20);
    expect(getGeminiDailyScanUsage("quota-p1", "2026-08-23").counts["gemini-3.7-flash"]).toBe(0);
    expect(getGeminiDailyScanUsage("quota-p2", "2026-08-22").counts["gemini-3.7-flash"]).toBe(0);
  });

  it("keeps at most sixty recent workout recommendations and replaces the same day", async () => {
    const { saveWorkoutRecommendations, upsertWorkoutRecommendation } = await import("./storage");
    const recommendations = Array.from({ length: 61 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10);
      return {
        profileId: "p1",
        day,
        generatedAt: `${day}T12:00:00.000Z`,
        preferences: {},
        recommendation: {},
      } as SavedWorkoutRecommendation;
    });

    saveWorkoutRecommendations("p1", recommendations);
    const saved = JSON.parse(localStorage.getItem("ht:workoutRecommendations:p1") ?? "[]") as SavedWorkoutRecommendation[];
    expect(saved).toHaveLength(60);
    expect(saved[0]?.day).toBe("2026-01-02");

    upsertWorkoutRecommendation({
      ...recommendations[30],
      generatedAt: "2026-01-31T18:00:00.000Z",
    });
    const replaced = JSON.parse(localStorage.getItem("ht:workoutRecommendations:p1") ?? "[]") as SavedWorkoutRecommendation[];
    expect(replaced.filter((item) => item.day === "2026-01-31")).toHaveLength(1);
    expect(replaced.find((item) => item.day === "2026-01-31")?.generatedAt).toBe("2026-01-31T18:00:00.000Z");
  });

  it("keeps recent recipes per profile and replaces the recipe for the same day", async () => {
    const { saveRecipeRecommendations, upsertRecipeRecommendation } = await import("./storage");
    const recommendation = {
      title: "Chicken rice bowl",
      summary: "A warm and balanced bowl.",
      totalCalories: 390,
      proteinG: 35,
      carbsG: 42,
      fatG: 9,
      prepMinutes: 10,
      cookMinutes: 20,
      ingredients: [{ name: "Chicken", amount: "120 g" }],
      steps: ["Cook the chicken.", "Serve with rice."],
      portionNote: "Makes one bowl.",
      tips: [],
    };
    const recipes = Array.from({ length: 61 }, (_, index) => {
      const day = new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10);
      return {
        profileId: "p1",
        day,
        generatedAt: `${day}T12:00:00.000Z`,
        remainingCalories: 800,
        calorieBudget: 400,
        description: "A warm chicken meal",
        recommendation,
      } satisfies SavedRecipeRecommendation;
    });

    saveRecipeRecommendations("p1", recipes);
    const saved = JSON.parse(localStorage.getItem("ht:recipeRecommendations:p1") ?? "[]") as SavedRecipeRecommendation[];
    expect(saved).toHaveLength(60);
    expect(saved[0]?.day).toBe("2026-01-02");

    upsertRecipeRecommendation({
      ...recipes[30],
      generatedAt: "2026-01-31T18:00:00.000Z",
    });
    const replaced = JSON.parse(localStorage.getItem("ht:recipeRecommendations:p1") ?? "[]") as SavedRecipeRecommendation[];
    expect(replaced.filter((item) => item.day === "2026-01-31")).toHaveLength(1);
    expect(replaced.find((item) => item.day === "2026-01-31")?.generatedAt).toBe("2026-01-31T18:00:00.000Z");
  });
});
