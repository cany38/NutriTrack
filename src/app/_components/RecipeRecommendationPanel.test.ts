import { describe, expect, it } from "vitest";
import { parseEntries } from "@/lib/validation";
import { buildRecipeFoodEntry, buildRecipeRecommendationBody, recipeBudgetForPercent } from "./RecipeRecommendationPanel";

describe("recipe recommendation request", () => {
  it("calculates percentage budgets within the daily remainder", () => {
    expect(recipeBudgetForPercent(821, 50)).toBe(411);
    expect(recipeBudgetForPercent(1, 25)).toBe(1);
    expect(recipeBudgetForPercent(820, 100)).toBe(820);
    expect(recipeBudgetForPercent(0, 50)).toBe(0);
  });

  it("sends only the day, calorie values, description, and model exclusions", () => {
    const body = buildRecipeRecommendationBody({
      day: "2026-08-24",
      remainingCalories: 820,
      calorieBudget: 410,
      description: "  A warm chicken meal  ",
      excludedModels: ["gemini-3.7-flash"],
    });
    expect(body).toEqual({
      action: "generate",
      day: "2026-08-24",
      remainingCalories: 820,
      calorieBudget: 410,
      description: "A warm chicken meal",
      excludedModels: ["gemini-3.7-flash"],
    });
    expect(JSON.stringify(body)).not.toContain("profileId");
    expect(JSON.stringify(body)).not.toContain("weightKg");
  });
});

describe("logging a recipe", () => {
  it("keeps the entry valid after a reload when the portion note is long", () => {
    const portionNote = "One generous bowl, roughly 450 g in total, including the rice, the grilled chicken, the vegetables and the yogurt sauce on top.";
    expect(portionNote.length).toBeGreaterThan(120);
    const entry = buildRecipeFoodEntry({
      title: "Chicken rice bowl",
      summary: "A warm bowl.",
      totalCalories: 600,
      proteinG: 40,
      carbsG: 60,
      fatG: 15,
      prepMinutes: 10,
      cookMinutes: 20,
      ingredients: [{ name: "Rice", amount: "100 g" }],
      steps: ["Cook the rice.", "Serve."],
      portionNote,
      tips: [],
    }, { id: "e1", profileId: "p1", day: "2026-08-24", createdAt: "2026-08-24T12:00:00.000Z" });

    expect(entry.items[0].quantity.length).toBeLessThanOrEqual(120);
    expect(parseEntries(JSON.parse(JSON.stringify([entry])))).toHaveLength(1);
  });
});
