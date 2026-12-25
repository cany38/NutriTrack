import { describe, expect, it } from "vitest";
import type { Profile, WeightMeasurement } from "./storage";
import {
  calculateAdaptivePlan,
  calculateWeightTrendKgPerWeek,
  deficitTaperFactor,
  estimateMeasuredTdee,
  TAPER_GRACE_WEEKS,
  suggestDietBreakRange,
  type AdaptiveInput,
  type DailyIntake,
} from "./adaptive";

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "p1",
    name: "Demo",
    createdAt: "2026-01-01T00:00:00.000Z",
    metrics: {
      weightKg: 80,
      heightCm: 178,
      ageYears: 30,
      sex: "male",
      activityLevel: "moderate",
    },
    goal: "lose",
    dietAggressiveness: "moderate",
    ...overrides,
  };
}

function measurementsFrom(startDay: string, startKg: number, weeklyChangeKg: number, weeks: number): WeightMeasurement[] {
  const start = Date.parse(`${startDay}T00:00:00.000Z`);
  return Array.from({ length: weeks + 1 }, (_, i) => ({
    profileId: "p1",
    date: new Date(start + i * 7 * 86400000).toISOString().slice(0, 10),
    weightKg: Math.round((startKg + i * weeklyChangeKg) * 10) / 10,
  }));
}

function intakesFrom(startDay: string, dailyCalories: number, days: number): DailyIntake[] {
  const start = Date.parse(`${startDay}T00:00:00.000Z`);
  return Array.from({ length: days }, (_, i) => ({
    day: new Date(start + i * 86400000).toISOString().slice(0, 10),
    calories: dailyCalories,
  }));
}

function baseInput(overrides: Partial<AdaptiveInput> = {}): AdaptiveInput {
  return {
    profile: makeProfile(),
    formulaTdee: 2500,
    measurements: [],
    dailyIntakes: [],
    goal: "lose",
    aggressiveness: "moderate",
    today: "2026-08-20",
    ...overrides,
  };
}

describe("calculateWeightTrendKgPerWeek", () => {
  it("returns null with fewer than two measurements", () => {
    expect(calculateWeightTrendKgPerWeek([])).toBeNull();
    expect(calculateWeightTrendKgPerWeek([{ profileId: "p1", date: "2026-08-01", weightKg: 80 }])).toBeNull();
  });

  it("computes a weekly slope from a linear series", () => {
    const ms = measurementsFrom("2026-07-01", 80, -0.7, 6);
    expect(calculateWeightTrendKgPerWeek(ms)).toBeCloseTo(-0.7, 1);
  });
});

describe("estimateMeasuredTdee", () => {
  it("adds back the deficit implied by weight loss", () => {
    const tdee = estimateMeasuredTdee(-0.7, 1800);
    expect(tdee).toBeCloseTo(1800 + (0.7 / 7) * 7700, 0);
  });
});

describe("calculateAdaptivePlan", () => {
  it("falls back to formula TDEE with no data", () => {
    const result = calculateAdaptivePlan(baseInput());
    expect(result.estimatedTdee).toBe(2500);
    expect(result.tdeeConfidence).toBe("low");
    expect(result.targetCalories).toBeLessThan(2500);
    expect(result.targetCalories).toBeGreaterThanOrEqual(1500);
  });

  it("blends measured TDEE when enough data exists", () => {
    const measurements = measurementsFrom("2026-07-01", 80, -0.7, 6);
    const dailyIntakes = intakesFrom("2026-07-01", 1800, 50);
    const result = calculateAdaptivePlan(baseInput({ measurements, dailyIntakes }));
    expect(result.estimatedTdee).toBeGreaterThan(2500);
    expect(result.tdeeConfidence).not.toBe("low");
  });

  it("never targets below the sex floor", () => {
    const profile = makeProfile({ metrics: { weightKg: 50, heightCm: 160, ageYears: 25, sex: "female", activityLevel: "sedentary" } });
    const result = calculateAdaptivePlan(baseInput({ profile, formulaTdee: 1400, aggressiveness: "aggressive" }));
    expect(result.targetCalories).toBeGreaterThanOrEqual(1200);
  });

  it("caps aggressive pace at 1% of body weight per week", () => {
    const profile = makeProfile({ metrics: { weightKg: 60, heightCm: 170, ageYears: 30, sex: "male", activityLevel: "moderate" } });
    const result = calculateAdaptivePlan(baseInput({ profile, formulaTdee: 2200, aggressiveness: "aggressive" }));
    expect(result.plannedWeeklyRateKg).toBeLessThanOrEqual(0.6);
  });

  it("flags elevated muscle loss risk above 1% body weight per week", () => {
    const profile = makeProfile({ metrics: { weightKg: 55, heightCm: 165, ageYears: 28, sex: "female", activityLevel: "active" } });
    const result = calculateAdaptivePlan(baseInput({ profile, formulaTdee: 2400, aggressiveness: "aggressive" }));
    expect(["moderate", "elevated"]).toContain(result.muscleLossRisk);
  });

  it("suggests a diet break once the deficit has run eight weeks", () => {
    const dailyIntakes = intakesFrom("2026-06-20", 2000, 70);
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.consecutiveDeficitWeeks).toBeGreaterThanOrEqual(8);
    expect(result.dietBreakSuggested).toBe(true);
    expect(result.dietBreakReason).toContain("8 weeks");
  });

  it("does not suggest a diet break during an active break", () => {
    const dailyIntakes = intakesFrom("2026-07-01", 1800, 50);
    const result = calculateAdaptivePlan(
      baseInput({ dailyIntakes, activeDietBreak: { startDay: "2026-08-17", endDay: "2026-08-23" } }),
    );
    expect(result.onDietBreak).toBe(true);
    expect(result.dietBreakSuggested).toBe(false);
    expect(result.targetCalories).toBe(result.estimatedTdee);
    expect(result.plannedWeeklyRateKg).toBe(0);
  });

  it("targets maintenance for maintain goal", () => {
    const result = calculateAdaptivePlan(baseInput({ goal: "maintain" }));
    expect(result.targetCalories).toBe(2500);
    expect(result.plannedWeeklyRateKg).toBe(0);
  });

  it("targets a modest surplus for gain goal", () => {
    const result = calculateAdaptivePlan(baseInput({ goal: "gain" }));
    expect(result.targetCalories).toBeGreaterThan(2500);
    expect(result.targetCalories).toBeLessThanOrEqual(2500 + 350);
    expect(result.plannedWeeklyRateKg).toBeGreaterThan(0);
    expect(result.plannedWeeklyRateKg).toBeCloseTo((result.targetCalories - 2500) * 7 / 7700, 2);
  });

  it("raises protein target during a deficit", () => {
    const deficit = calculateAdaptivePlan(baseInput());
    const maintenance = calculateAdaptivePlan(baseInput({ goal: "maintain" }));
    expect(deficit.targetMacros.proteinG).toBeGreaterThan(maintenance.targetMacros.proteinG);
  });
});

describe("deficitTaperFactor", () => {
  it("holds the full deficit through the grace period", () => {
    expect(deficitTaperFactor(0)).toBe(1);
    expect(deficitTaperFactor(TAPER_GRACE_WEEKS)).toBe(1);
  });

  it("eases the deficit a slice per week after the grace period", () => {
    expect(deficitTaperFactor(TAPER_GRACE_WEEKS + 1)).toBeCloseTo(0.96, 5);
    expect(deficitTaperFactor(TAPER_GRACE_WEEKS + 5)).toBeCloseTo(0.8, 5);
  });

  it("stops easing at the floor so the plan stays a deficit", () => {
    expect(deficitTaperFactor(TAPER_GRACE_WEEKS + 10)).toBeCloseTo(0.6, 5);
    expect(deficitTaperFactor(60)).toBeCloseTo(0.6, 5);
  });
});

describe("deficit taper", () => {
  it("leaves the target untouched during the grace period", () => {
    const dailyIntakes = intakesFrom("2026-08-06", 2000, 15);
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.deficitTaper.weeksInDeficit).toBe(TAPER_GRACE_WEEKS);
    expect(result.deficitTaper.factor).toBe(1);
    expect(result.deficitTaper.addedBackKcal).toBe(0);
    expect(result.targetCalories).toBe(2000);
    // The very next week of the phase is where the target starts moving.
    expect(result.deficitTaper.nextIncreaseKcal).toBeGreaterThan(0);
  });

  it("raises the target week by week once the diet runs long", () => {
    const short = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-07-23", 2000, 29) }));
    const long = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-06-04", 2000, 78) }));
    expect(long.deficitTaper.weeksInDeficit).toBeGreaterThan(short.deficitTaper.weeksInDeficit);
    expect(long.targetCalories).toBeGreaterThan(short.targetCalories);
    expect(long.deficitTaper.addedBackKcal).toBeGreaterThan(0);
    expect(long.deficitTaper.nextIncreaseKcal).toBeGreaterThan(0);
  });

  it("never gives back more than the retained deficit floor", () => {
    const dailyIntakes = intakesFrom("2026-01-01", 2000, 240);
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.deficitTaper.atFloor).toBe(true);
    expect(result.deficitTaper.nextIncreaseKcal).toBe(0);
    // Moderate on a 2500 kcal TDEE opens at the 20 percent cap, 500 kcal.
    expect(result.targetCalories).toBe(2500 - 500 * 0.6);
    expect(result.targetCalories).toBeLessThan(result.estimatedTdee);
  });

  it("slows the planned pace as the deficit eases", () => {
    const short = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-07-23", 2000, 29) }));
    const long = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-01-01", 2000, 240) }));
    expect(long.plannedWeeklyRateKg).toBeLessThan(short.plannedWeeklyRateKg);
  });

  it("survives sparse logging instead of resetting on it", () => {
    // Two logged days a week for ten weeks: still a diet, just a patchy log.
    const start = Date.parse("2026-06-11T00:00:00.000Z");
    const dailyIntakes = Array.from({ length: 20 }, (_, i) => ({
      day: new Date(start + Math.floor(i / 2) * 7 * 86400000 + (i % 2) * 86400000)
        .toISOString()
        .slice(0, 10),
      calories: 2000,
    }));
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.deficitTaper.phaseStartDay).toBe("2026-06-11");
    expect(result.deficitTaper.weeksInDeficit).toBe(10);
    expect(result.deficitTaper.addedBackKcal).toBeGreaterThan(0);
  });

  it("never lets a missed week claw back calories already handed out", () => {
    const full = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-06-04", 2000, 78) }));
    // The same phase with the most recent week left unlogged.
    const withGap = calculateAdaptivePlan(baseInput({ dailyIntakes: intakesFrom("2026-06-04", 2000, 71) }));
    expect(withGap.deficitTaper.weeksInDeficit).toBe(full.deficitTaper.weeksInDeficit);
    expect(withGap.targetCalories).toBe(full.targetCalories);
  });

  it("restarts the phase after a three week logging blackout", () => {
    const dailyIntakes = [
      ...intakesFrom("2026-05-01", 2000, 60),
      ...intakesFrom("2026-08-14", 2000, 7),
    ];
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.deficitTaper.phaseStartDay).toBe("2026-08-14");
    expect(result.deficitTaper.weeksInDeficit).toBe(0);
    expect(result.deficitTaper.addedBackKcal).toBe(0);
  });

  it("restarts the phase from the day a diet break ended", () => {
    const dailyIntakes = intakesFrom("2026-01-01", 2000, 240);
    const result = calculateAdaptivePlan(
      baseInput({ dailyIntakes, activeDietBreak: { startDay: "2026-07-27", endDay: "2026-08-09" } }),
    );
    expect(result.onDietBreak).toBe(false);
    expect(result.deficitTaper.phaseStartDay).toBe("2026-08-10");
    expect(result.deficitTaper.weeksInDeficit).toBe(1);
  });

  it("resets the taper while a diet break is running", () => {
    const dailyIntakes = intakesFrom("2026-01-01", 2000, 240);
    const result = calculateAdaptivePlan(
      baseInput({ dailyIntakes, activeDietBreak: { startDay: "2026-08-17", endDay: "2026-08-23" } }),
    );
    expect(result.onDietBreak).toBe(true);
    expect(result.deficitTaper.weeksInDeficit).toBe(0);
    expect(result.regularTargetCalories).toBe(2000);
  });

  it("keeps the compliance streak intact while the target climbs", () => {
    const dailyIntakes = Array.from({ length: 84 }, (_, i) => {
      const day = new Date(Date.parse("2026-05-29T00:00:00.000Z") + i * 86400000);
      const weeksAgo = Math.floor((Date.parse("2026-08-20T00:00:00.000Z") - day.getTime()) / (7 * 86400000));
      return {
        day: day.toISOString().slice(0, 10),
        calories: 2500 - 500 * deficitTaperFactor(12 - weeksAgo),
      };
    });
    const result = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    expect(result.consecutiveDeficitWeeks).toBeGreaterThanOrEqual(8);
    expect(result.dietBreakSuggested).toBe(true);
  });

  it("runs the phase clock forward when a later day is asked about", () => {
    const dailyIntakes = intakesFrom("2026-08-06", 2000, 15);
    const now = calculateAdaptivePlan(baseInput({ dailyIntakes }));
    const later = calculateAdaptivePlan(
      baseInput({ dailyIntakes, today: "2026-10-27", asOf: "2026-08-20" }),
    );
    expect(now.deficitTaper.weeksInDeficit).toBe(2);
    expect(later.deficitTaper.weeksInDeficit).toBe(11);
    expect(later.deficitTaper.phaseStartDay).toBe(now.deficitTaper.phaseStartDay);
    expect(later.targetCalories).toBeGreaterThan(now.targetCalories);
  });

  it("still calls a phase dormant when the silence is real rather than projected", () => {
    const dailyIntakes = intakesFrom("2026-08-06", 2000, 15);
    const stale = calculateAdaptivePlan(
      baseInput({ dailyIntakes, today: "2026-10-27", asOf: "2026-10-27" }),
    );
    expect(stale.deficitTaper.phaseStartDay).toBeNull();
    expect(stale.deficitTaper.weeksInDeficit).toBe(0);
  });

  it("does not taper a gain or maintain plan", () => {
    const dailyIntakes = intakesFrom("2026-01-01", 2000, 240);
    for (const goal of ["gain", "maintain"] as const) {
      const result = calculateAdaptivePlan(baseInput({ dailyIntakes, goal }));
      expect(result.deficitTaper.weeksInDeficit).toBe(0);
      expect(result.deficitTaper.factor).toBe(1);
      expect(result.deficitTaper.addedBackKcal).toBe(0);
    }
  });
});

describe("suggestDietBreakRange", () => {
  it("returns a one week range by default", () => {
    const range = suggestDietBreakRange("2026-08-20");
    expect(range.startDay).toBe("2026-08-20");
    expect(range.endDay).toBe("2026-08-26");
  });

  it("ignores a measured burn that contradicts the logged intake", () => {
    // The reported profile: 97.4 kg male, formula burn 2905, logging while the
    // scale climbs about 0.84 kg a week. Measured burn is intake minus weight
    // change, so ~1700 kcal of logging reads as 777 kcal a day, below his own
    // 1874 kcal BMR. The two inputs disagree; the data is not a metabolism.
    //
    // The old guard was a single `measured > 800` threshold. Once the logged
    // average edged past ~1725 the measured burn cleared it, alpha jumped
    // straight to 0.85, the estimate collapsed from 2905 to about 1180 and the
    // target fell onto the 1500 kcal floor. One logged meal moved the target by
    // hundreds of kcal and rewrote the whole penalty history with it.
    const profile = makeProfile({
      metrics: { weightKg: 97.4, heightCm: 175, ageYears: 19, sex: "male", activityLevel: "moderate", bodyFatPercent: 28.5 },
      dietAggressiveness: "extreme",
    });
    // The real 13 weigh ins, spanning 20 days so the blend window opens.
    const measurements: WeightMeasurement[] = [
      ["2026-08-18", 95.0], ["2026-08-19", 94.0], ["2026-08-20", 96.0],
      ["2026-08-21", 95.0], ["2026-08-23", 99.0], ["2026-08-25", 99.7],
      ["2026-08-29", 98.7], ["2026-08-31", 97.8], ["2026-09-01", 97.5],
      ["2026-09-03", 97.6], ["2026-09-05", 97.8], ["2026-09-06", 97.6],
      ["2026-09-07", 97.4],
    ].map(([date, weightKg]) => ({ profileId: "p1", date: date as string, weightKg: weightKg as number }));

    const planAt = (dailyCalories: number) =>
      calculateAdaptivePlan(baseInput({
        profile,
        formulaTdee: 2905,
        measurements,
        dailyIntakes: intakesFrom("2026-08-21", dailyCalories, 18),
        aggressiveness: "extreme",
        today: "2026-09-07",
      }));

    // Straddle the old 800 kcal threshold: 1700 kcal of logging measures 776,
    // 1800 kcal measures 876. Both are far under the formula burn, so both are
    // now rejected and the target no longer flips on a single logged meal.
    const quiet = planAt(1700);
    const loud = planAt(1800);
    expect(quiet.estimatedTdee).toBe(2905);
    expect(loud.estimatedTdee).toBe(2905);
    expect(loud.targetCalories).toBe(quiet.targetCalories);
    expect(loud.targetCalories).toBe(1834);
    // The contradiction is reported instead of blaming thin data.
    expect(loud.warnings.some((w) => w.includes("do not add up"))).toBe(true);
  });
});
