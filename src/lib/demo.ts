import type { FoodEntry, Goal, MacroResult, Profile, WeightMeasurement } from "./storage";
import { createId, saveEntries, saveMeasurements, upsertProfile } from "./storage";
import type { Aggressiveness } from "./tracking";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDay(offsetDays: number, from: Date): string {
  const d = new Date(from);
  d.setDate(d.getDate() - offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const MEALS: Array<{ name: string; items: Array<[string, number, number, number, number]> }> = [
  { name: "Oatmeal with berries", items: [["Oats", 350, 12, 60, 6], ["Blueberries", 60, 1, 14, 0], ["Almond milk", 40, 1, 2, 2]] },
  { name: "Grilled chicken salad", items: [["Chicken breast", 220, 42, 0, 5], ["Mixed greens", 25, 2, 4, 0], ["Olive oil dressing", 90, 0, 1, 9]] },
  { name: "Salmon and rice", items: [["Salmon fillet", 280, 30, 0, 17], ["Brown rice", 210, 5, 44, 2], ["Broccoli", 40, 3, 7, 0]] },
  { name: "Turkey wrap", items: [["Whole wheat tortilla", 140, 4, 24, 3], ["Turkey slices", 110, 18, 1, 3], ["Avocado", 80, 1, 4, 7]] },
  { name: "Lentil soup", items: [["Red lentils", 230, 15, 40, 1], ["Vegetables", 50, 2, 10, 0], ["Olive oil", 60, 0, 0, 7]] },
  { name: "Greek yogurt bowl", items: [["Greek yogurt", 130, 17, 6, 4], ["Granola", 120, 3, 20, 3], ["Honey", 60, 0, 16, 0]] },
  { name: "Beef stir fry", items: [["Lean beef", 240, 32, 0, 12], ["Mixed vegetables", 60, 3, 10, 0], ["Soy sauce", 10, 1, 1, 0]] },
  { name: "Egg breakfast", items: [["Eggs", 160, 12, 1, 11], ["Whole grain toast", 90, 4, 16, 1], ["Tomato", 20, 1, 4, 0]] },
];

function mealCalories(meal: (typeof MEALS)[number]): number {
  return meal.items.reduce((sum, item) => sum + item[1], 0);
}

interface SampleSpec {
  name: string;
  seed: number;
  goal: Goal;
  dietAggressiveness: Aggressiveness;
  heightCm: number;
  ageYears: number;
  sex: "male" | "female";
  activityLevel: Profile["metrics"]["activityLevel"];
  startWeightKg: number;
  dailyWeightBase: number;
  dailyWeightSpan: number;
  startBodyFatPercent: number;
  dailyBodyFatChange: number;
  targetWeightKg: number;
  targetBodyFatPercent: number;
  dailyCaloriesMin: number;
  dailyCaloriesMax: number;
  minMeals: number;
  extraMealChance: number;
}

const SAMPLE_SPECS: Record<Goal, SampleSpec> = {
  lose: {
    name: "Alex",
    seed: 20260821,
    goal: "lose",
    dietAggressiveness: "moderate",
    heightCm: 178,
    ageYears: 30,
    sex: "male",
    activityLevel: "moderate",
    startWeightKg: 82.5,
    dailyWeightBase: -0.085,
    dailyWeightSpan: 0.03,
    startBodyFatPercent: 22,
    dailyBodyFatChange: -0.065,
    targetWeightKg: 72,
    targetBodyFatPercent: 15,
    dailyCaloriesMin: 2120,
    dailyCaloriesMax: 2280,
    minMeals: 3,
    extraMealChance: 0.35,
  },
  maintain: {
    name: "Mia",
    seed: 20260914,
    goal: "maintain",
    dietAggressiveness: "light",
    heightCm: 165,
    ageYears: 29,
    sex: "female",
    activityLevel: "light",
    startWeightKg: 62.2,
    dailyWeightBase: -0.006,
    dailyWeightSpan: 0.012,
    startBodyFatPercent: 26,
    dailyBodyFatChange: -0.002,
    targetWeightKg: 62,
    targetBodyFatPercent: 24,
    dailyCaloriesMin: 1760,
    dailyCaloriesMax: 1860,
    minMeals: 3,
    extraMealChance: 0.45,
  },
  gain: {
    name: "Sam",
    seed: 20261007,
    goal: "gain",
    dietAggressiveness: "light",
    heightCm: 181,
    ageYears: 26,
    sex: "male",
    activityLevel: "moderate",
    startWeightKg: 68.4,
    dailyWeightBase: 0.008,
    dailyWeightSpan: 0.019,
    startBodyFatPercent: 11.2,
    dailyBodyFatChange: 0.012,
    targetWeightKg: 75,
    targetBodyFatPercent: 13,
    dailyCaloriesMin: 2700,
    dailyCaloriesMax: 2820,
    minMeals: 4,
    extraMealChance: 0.5,
  },
};

export const SAMPLE_GOALS: readonly Goal[] = ["lose", "maintain", "gain"];

export interface DemoResult {
  profileId: string;
  measurementCount: number;
  entryCount: number;
}

/**
 * Creates one sample profile with deterministic history for the given goal.
 * The profile is new every time, so it never replaces a real profile.
 */
export function loadDemoProfile(goal: Goal = "lose", today = new Date()): DemoResult {
  const spec = SAMPLE_SPECS[goal];
  const rand = mulberry32(spec.seed);
  const profileId = `demo-${createId()}`;

  const totalDays = 50;
  const measurements: WeightMeasurement[] = [];
  let weight = spec.startWeightKg;
  for (let d = totalDays - 1; d >= 0; d--) {
    const noise = (rand() - 0.5) * 0.5;
    const value = Math.round((weight + noise) * 10) / 10;
    const elapsed = totalDays - 1 - d;
    const fatBase = spec.startBodyFatPercent + elapsed * spec.dailyBodyFatChange;
    measurements.push({
      profileId,
      date: isoDay(d, today),
      weightKg: value,
      bodyFatPercent: Math.round(Math.max(6, fatBase + (rand() - 0.5) * 0.4) * 10) / 10,
    });
    weight += spec.dailyWeightBase + rand() * spec.dailyWeightSpan;
  }

  const latest = measurements[measurements.length - 1];
  const profile: Profile = {
    id: profileId,
    name: spec.name,
    createdAt: new Date(today).toISOString(),
    metrics: {
      weightKg: latest?.weightKg ?? spec.startWeightKg,
      heightCm: spec.heightCm,
      ageYears: spec.ageYears,
      bodyFatPercent: latest?.bodyFatPercent ?? spec.startBodyFatPercent,
      sex: spec.sex,
      activityLevel: spec.activityLevel,
    },
    goal: spec.goal,
    dietAggressiveness: spec.dietAggressiveness,
    targetWeightKg: spec.targetWeightKg,
    targetBodyFatPercent: spec.targetBodyFatPercent,
    isSample: true,
  };

  const days = 60;
  const entries: FoodEntry[] = [];
  for (let d = days - 1; d >= 0; d--) {
    const day = isoDay(d, today);
    const dayBudget = spec.dailyCaloriesMin + rand() * (spec.dailyCaloriesMax - spec.dailyCaloriesMin);
    const mealCount = spec.minMeals + (rand() < spec.extraMealChance ? 1 : 0);
    const used = new Set<number>();
    const picked: Array<(typeof MEALS)[number]> = [];
    for (let m = 0; m < mealCount; m++) {
      let idx = Math.floor(rand() * MEALS.length);
      while (used.has(idx)) idx = (idx + 1) % MEALS.length;
      used.add(idx);
      picked.push(MEALS[idx]);
    }
    const baseTotal = picked.reduce((sum, meal) => sum + mealCalories(meal), 0);
    const scale = dayBudget / baseTotal;
    for (const meal of picked) {
      const items: MacroResult[] = meal.items.map(([name, cal, p, c, f]) => ({
        name,
        quantity: "1 serving",
        calories: Math.round(cal * scale),
        proteinG: Math.round(p * scale * 10) / 10,
        carbsG: Math.round(c * scale * 10) / 10,
        fatG: Math.round(f * scale * 10) / 10,
        confidence: rand() < 0.7 ? "high" : "medium",
      }));
      entries.push({
        id: createId(),
        profileId,
        createdAt: `${day}T12:00:00.000Z`,
        day,
        mealName: meal.name,
        items,
        totalCalories: items.reduce((s, i) => s + i.calories, 0),
        totalProteinG: Math.round(items.reduce((s, i) => s + i.proteinG, 0) * 10) / 10,
        totalCarbsG: Math.round(items.reduce((s, i) => s + i.carbsG, 0) * 10) / 10,
        totalFatG: Math.round(items.reduce((s, i) => s + i.fatG, 0) * 10) / 10,
      });
    }
  }

  upsertProfile(profile);
  saveMeasurements(profileId, measurements);
  saveEntries(profileId, entries);

  return { profileId, measurementCount: measurements.length, entryCount: entries.length };
}

export function loadSampleProfiles(today = new Date()): DemoResult[] {
  return SAMPLE_GOALS.map((goal) => loadDemoProfile(goal, today));
}
