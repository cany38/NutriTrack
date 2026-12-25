import type { FoodEntry, MacroResult } from "./storage";
import { createId } from "./storage";

export interface ManualMealValues {
  profileId: string;
  day: string;
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  id?: string;
  createdAt?: string;
}

export type ManualMealError = "manual.error.name" | "manual.error.calories" | "manual.error.macros";

export type ManualMealResult = { ok: true; entry: FoodEntry } | { ok: false; error: ManualMealError };

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Builds a food entry from numbers the user typed in, without calling Gemini. */
export function buildManualEntry(values: ManualMealValues): ManualMealResult {
  const name = values.name.trim();
  if (!name || name.length > 200) return { ok: false, error: "manual.error.name" };
  if (!Number.isFinite(values.calories) || values.calories <= 0 || values.calories > 20000) {
    return { ok: false, error: "manual.error.calories" };
  }
  const macros = [values.proteinG, values.carbsG, values.fatG];
  if (macros.some((value) => !Number.isFinite(value) || value < 0 || value > 2000)) {
    return { ok: false, error: "manual.error.macros" };
  }

  const calories = Math.round(values.calories);
  const proteinG = round1(values.proteinG);
  const carbsG = round1(values.carbsG);
  const fatG = round1(values.fatG);
  const items: MacroResult[] = [
    {
      name: name.slice(0, 120),
      quantity: "1 serving",
      calories: calories,
      proteinG,
      carbsG,
      fatG,
      confidence: "high",
    },
  ];

  return {
    ok: true,
    entry: {
      id: values.id ?? createId(),
      profileId: values.profileId,
      createdAt: values.createdAt ?? new Date().toISOString(),
      day: values.day,
      mealName: name,
      items,
      totalCalories: calories,
      totalProteinG: proteinG,
      totalCarbsG: carbsG,
      totalFatG: fatG,
      modelUsed: "manual",
    },
  };
}
