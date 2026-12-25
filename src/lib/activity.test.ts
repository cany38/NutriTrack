import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACTIVITY_PLAN,
  WORKOUT_DAY_LIMITS,
  averageCaffeineMg,
  averageTotalCaffeineMg,
  caffeineAllowanceByDay,
  caffeineToleranceFactor,
  calculateActivityBalance,
  describeActivityBalance,
  estimateCaffeineEffectKcal,
  estimateEquivalentSteps,
  estimateStepAdjustmentKcal,
  getActivityCarryoverForDay,
  isScheduledWorkoutDay,
  normalizeActivityCarryovers,
  defaultActivityPlan,
  activityPlanForLevel,
  activityBalanceTargetDay,
  foodCaffeineMgForDay,
  sumItemCaffeineMg,
  stepTargetAfterBalance,
} from "./activity";
import type { ActivityCheckIn } from "./storage";

function checkIn(day: string, caffeineMg: number): ActivityCheckIn {
  return { profileId: "p1", day, caffeineMg, updatedAt: `${day}T12:00:00.000Z` };
}

describe("activity balance", () => {
  it("recognizes the three default workout days", () => {
    expect(isScheduledWorkoutDay("2026-08-24", DEFAULT_ACTIVITY_PLAN)).toBe(true);
    expect(isScheduledWorkoutDay("2026-08-25", DEFAULT_ACTIVITY_PLAN)).toBe(false);
  });

  it("matches workout day ranges to the profile activity level", () => {
    expect(WORKOUT_DAY_LIMITS.light).toEqual({ min: 1, max: 3 });
    expect(WORKOUT_DAY_LIMITS.moderate).toEqual({ min: 3, max: 5 });
    expect(defaultActivityPlan("active").workoutDays).toHaveLength(6);
    expect(defaultActivityPlan("sedentary").stepGoal).toBe(5000);
    expect(defaultActivityPlan("moderate").stepGoal).toBe(8500);
    expect(defaultActivityPlan("veryActive").stepGoal).toBe(12000);
    expect(activityPlanForLevel("sedentary", { ...DEFAULT_ACTIVITY_PLAN, workoutDays: [1, 2, 3, 4, 5] }).workoutDays).toHaveLength(2);
    expect(activityPlanForLevel("sedentary", DEFAULT_ACTIVITY_PLAN).stepGoal).toBe(5000);
    expect(activityPlanForLevel("sedentary", { ...DEFAULT_ACTIVITY_PLAN, stepGoalCustomized: true }).stepGoal).toBe(10000);
    expect(activityPlanForLevel("active", { ...DEFAULT_ACTIVITY_PLAN, workoutDays: [1, 3] }).workoutDays).toHaveLength(6);
  });

  it("calculates simple personal calorie equivalent for steps", () => {
    expect(estimateStepAdjustmentKcal({ steps: 15000, stepGoal: 10000, weightKg: 70 })).toBe(200);
    expect(estimateStepAdjustmentKcal({ steps: 5000, stepGoal: 10000, weightKg: 70 })).toBe(-200);
    expect(estimateStepAdjustmentKcal({ steps: 10400, stepGoal: 10000, weightKg: 70 })).toBe(16);
  });

  it("keeps large step rewards and penalties proportional to body weight", () => {
    expect(estimateStepAdjustmentKcal({ steps: 30000, stepGoal: 5000, weightKg: 50 })).toBe(714);
    expect(estimateStepAdjustmentKcal({ steps: 30000, stepGoal: 5000, weightKg: 100 })).toBe(1429);
    expect(estimateStepAdjustmentKcal({ steps: 1000, stepGoal: 5000, weightKg: 50 })).toBe(-114);
    expect(estimateStepAdjustmentKcal({ steps: 1000, stepGoal: 5000, weightKg: 100 })).toBe(-229);
    expect(estimateStepAdjustmentKcal({ steps: 5000, stepGoal: 0, weightKg: 70 })).toBe(200);
    expect(estimateEquivalentSteps(625, 100)).toBe(10900);
  });

  it("sends a past day balance to tomorrow from the current day", () => {
    expect(activityBalanceTargetDay("2026-08-18", "2026-08-22")).toBe("2026-08-23");
    expect(activityBalanceTargetDay("2026-08-22", "2026-08-22")).toBe("2026-08-23");
  });

  it("carries the full step shortfall into the displayed target", () => {
    expect(stepTargetAfterBalance(8500, 7500)).toBe(16000);
    expect(stepTargetAfterBalance(8500, -2500)).toBe(6000);
    expect(stepTargetAfterBalance(8500, -10000)).toBe(0);
  });

  it("does not add calories for a completed routine workout", () => {
    const result = calculateActivityBalance({
      checkIn: { day: "2026-08-24", steps: 10000, workoutStatus: "done" },
      plan: DEFAULT_ACTIVITY_PLAN,
      weightKg: 80,
    });
    expect(result.adjustmentKcal).toBe(0);
  });

  it("sums step and workout penalties when both are missed", () => {
    const result = calculateActivityBalance({
      checkIn: { day: "2026-08-24", steps: 1000, workoutStatus: "missed" },
      plan: DEFAULT_ACTIVITY_PLAN,
      weightKg: 95,
    });
    expect(result.adjustmentKcal).toBe(-988);
    expect(result.reason).toBe("combined");
  });

  it("moves an activity calorie penalty after a food penalty that already reaches the floor", () => {
    const schedule = normalizeActivityCarryovers({
      carryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -300, reason: "steps" }],
      foodCarryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -1305 }],
      today: "2026-08-24",
      baseTarget: 1805,
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-25", sourceDay: "2026-08-23", adjustmentKcal: -300, reason: "steps" },
    ]);
  });

  it("uses the room food left on the day, then carries the rest over", () => {
    // Food already cut the 24th by 1000, leaving 305 kcal of room above the
    // 500 floor. Activity takes that 305 and the remaining 195 moves to the
    // 25th.
    const schedule = normalizeActivityCarryovers({
      carryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -500, reason: "combined" }],
      foodCarryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -1000 }],
      today: "2026-08-24",
      baseTarget: 1805,
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -305, reason: "combined" },
      { forDay: "2026-08-25", sourceDay: "2026-08-23", adjustmentKcal: -195, reason: "combined" },
    ]);
    // Food already took 1000 of the 24th, so the extra 305 lands it on the floor.
    expect(1805 - 1000 + getActivityCarryoverForDay({ activityCarryovers: schedule }, "2026-08-24")).toBe(500);
    expect(1805 + getActivityCarryoverForDay({ activityCarryovers: schedule }, "2026-08-25")).toBe(1610);
  });

  it("walks a large penalty across as many days as it takes to land in full", () => {
    // 1817 target leaves 1317 kcal of room above the floor, so 3000 is repaid
    // in three days: two on the floor and 366 on the third.
    const schedule = normalizeActivityCarryovers({
      carryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -3000, reason: "combined" }],
      foodCarryovers: [],
      today: "2026-08-24",
      baseTarget: 1817,
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -1317, reason: "combined" },
      { forDay: "2026-08-25", sourceDay: "2026-08-23", adjustmentKcal: -1317, reason: "combined" },
      { forDay: "2026-08-26", sourceDay: "2026-08-23", adjustmentKcal: -366, reason: "combined" },
    ]);
    // Nothing is dropped on the way: the parts still sum to the whole penalty.
    expect(schedule.reduce((sum, item) => sum + item.adjustmentKcal, 0)).toBe(-3000);
    // And no day is pushed under the floor.
    for (const item of schedule) {
      expect(1817 + item.adjustmentKcal).toBeGreaterThanOrEqual(500);
    }
  });

  it("skips a day that food has already taken to the floor", () => {
    const schedule = normalizeActivityCarryovers({
      carryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -400, reason: "workout" }],
      foodCarryovers: [{ forDay: "2026-08-24", sourceDay: "2026-08-23", adjustmentKcal: -1317 }],
      today: "2026-08-24",
      baseTarget: 1817,
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-25", sourceDay: "2026-08-23", adjustmentKcal: -400, reason: "workout" },
    ]);
  });
});

describe("caffeine adaptation", () => {
  it("uses a rolling fourteen day average", () => {
    const entries = [checkIn("2026-08-09", 500), checkIn("2026-08-10", 140), checkIn("2026-08-23", 140)];
    expect(averageCaffeineMg(entries, "2026-08-23")).toBe(20);
  });

  it("reduces the modeled effect as regular intake rises", () => {
    expect(caffeineToleranceFactor(300)).toBeCloseTo(1 / 3);
    const occasional = estimateCaffeineEffectKcal({ caffeineMg: 200, bmrKcal: 1800, averageDailyMg: 0 });
    const regular = estimateCaffeineEffectKcal({ caffeineMg: 200, bmrKcal: 1800, averageDailyMg: 300 });
    expect(occasional.kcal).toBe(32);
    expect(regular.kcal).toBe(11);
    expect(regular.tolerancePercent).toBeLessThan(occasional.tolerancePercent);
  });

  it("credits six hours of raised resting burn at the dose ceiling", () => {
    // 1800 kcal per day is 75 per hour; a saturating dose adds 7 percent for six hours.
    const saturating = estimateCaffeineEffectKcal({ caffeineMg: 200, bmrKcal: 1800, averageDailyMg: 0 });
    expect(saturating.kcal).toBe(Math.round((1800 / 24) * 6 * 0.07));
  });

  it("treats doses beyond the ceiling as no larger than the ceiling", () => {
    const ceiling = estimateCaffeineEffectKcal({ caffeineMg: 200, bmrKcal: 1800, averageDailyMg: 0 });
    const beyond = estimateCaffeineEffectKcal({ caffeineMg: 600, bmrKcal: 1800, averageDailyMg: 0 });
    expect(beyond.kcal).toBe(ceiling.kcal);
  });

  it("scales linearly with dose below the ceiling", () => {
    const half = estimateCaffeineEffectKcal({ caffeineMg: 100, bmrKcal: 1800, averageDailyMg: 0 });
    const full = estimateCaffeineEffectKcal({ caffeineMg: 200, bmrKcal: 1800, averageDailyMg: 0 });
    expect(half.kcal).toBe(full.kcal / 2);
  });
});

describe("caffeine from logged meals", () => {
  const meal = (day: string, totalCaffeineMg?: number) => ({ day, totalCaffeineMg });

  it("totals only the positive per item caffeine estimates", () => {
    expect(sumItemCaffeineMg([{ caffeineMg: 80 }, { caffeineMg: 45 }])).toBe(125);
    expect(sumItemCaffeineMg([{ caffeineMg: 80 }, {}, { caffeineMg: undefined }])).toBe(80);
    expect(sumItemCaffeineMg([{ caffeineMg: -20 }, { caffeineMg: Number.NaN }])).toBe(0);
    expect(sumItemCaffeineMg([])).toBe(0);
  });

  it("sums the caffeine of every meal logged on one day and ignores other days", () => {
    const entries = [meal("2026-08-25", 95), meal("2026-08-25", 45), meal("2026-08-24", 200), meal("2026-08-25")];
    expect(foodCaffeineMgForDay(entries, "2026-08-25")).toBe(140);
    expect(foodCaffeineMgForDay(entries, "2026-08-24")).toBe(200);
    expect(foodCaffeineMgForDay(entries, "2026-08-23")).toBe(0);
  });

  it("averages caffeine across both the manual field and logged meals", () => {
    const checkIns = [checkIn("2026-08-25", 140)];
    // 140 manual + 140 from meals over a 14 day window
    expect(averageTotalCaffeineMg(checkIns, [meal("2026-08-25", 140)], "2026-08-25")).toBe(20);
    expect(averageTotalCaffeineMg(checkIns, [], "2026-08-25")).toBe(averageCaffeineMg(checkIns, "2026-08-25"));
  });

  it("counts meal caffeine on days that have no activity check in at all", () => {
    expect(averageTotalCaffeineMg([], [meal("2026-08-20", 280)], "2026-08-25")).toBe(20);
  });

  it("drops meal caffeine that falls outside the averaging window", () => {
    expect(averageTotalCaffeineMg([], [meal("2026-08-11", 280)], "2026-08-25")).toBe(0);
    expect(averageTotalCaffeineMg([], [meal("2026-08-12", 280)], "2026-08-25")).toBe(20);
  });
});

describe("caffeine allowance by day", () => {
  const meal = (day: string, totalCaffeineMg?: number) => ({ day, totalCaffeineMg });

  it("grants the modeled burn back as intake room on every day that carries caffeine", () => {
    const allowances = caffeineAllowanceByDay({
      checkIns: [checkIn("2026-08-25", 100)],
      entries: [meal("2026-08-25", 100), meal("2026-08-24", 200)],
      bmrKcal: 1800,
    });
    expect(allowances.get("2026-08-25")).toBe(
      estimateCaffeineEffectKcal({
        caffeineMg: 200,
        bmrKcal: 1800,
        averageDailyMg: averageTotalCaffeineMg(
          [checkIn("2026-08-25", 100)],
          [meal("2026-08-25", 100), meal("2026-08-24", 200)],
          "2026-08-25",
        ),
      }).kcal,
    );
    expect(allowances.get("2026-08-24")).toBeGreaterThan(0);
  });

  it("skips days without caffeine so they keep their plain target", () => {
    const allowances = caffeineAllowanceByDay({
      checkIns: [checkIn("2026-08-25", 0)],
      entries: [meal("2026-08-25"), meal("2026-08-24", 0)],
      bmrKcal: 1800,
    });
    expect(allowances.size).toBe(0);
  });

  it("shrinks the allowance for a habitual drinker", () => {
    const occasional = caffeineAllowanceByDay({
      checkIns: [checkIn("2026-08-25", 200)],
      entries: [],
      bmrKcal: 1800,
    });
    const habitual = caffeineAllowanceByDay({
      checkIns: Array.from({ length: 14 }, (_, index) =>
        checkIn(`2026-08-${String(12 + index).padStart(2, "0")}`, 300),
      ),
      entries: [],
      bmrKcal: 1800,
    });
    expect(habitual.get("2026-08-25")).toBeLessThan(occasional.get("2026-08-25") ?? 0);
  });
});

describe("activity balance breakdown", () => {
  const plan = { ...DEFAULT_ACTIVITY_PLAN, stepGoal: 8500, workoutMinutes: 60, workoutIntensity: "moderate" as const };
  const day = "2026-08-26"; // Wednesday, a scheduled workout day
  const weightKg = 100;

  function breakdownFor(steps: number | undefined) {
    const balance = calculateActivityBalance({
      checkIn: { day, steps, workoutStatus: "missed" },
      plan,
      weightKg,
    });
    return describeActivityBalance({ balance, steps, plan, weightKg });
  }

  it("splits the total into its step and workout parts", () => {
    const result = breakdownFor(2060);
    expect(result.steps).toMatchObject({ logged: 2060, goal: 8500, difference: -6440 });
    expect(result.workout).toMatchObject({ minutes: 60, intensity: "moderate", met: 6 });
    expect(result.steps!.kcal + result.workout!.kcal).toBe(result.rawKcal);
    expect(result.workout!.kcal).toBe(-525);
  });

  it("transfers the whole penalty however much room the day had left", () => {
    const result = breakdownFor(2060);
    expect(result.rawKcal).toBeLessThan(0);
    expect(result.rawKcal).toBe(result.steps!.kcal + result.workout!.kcal);
  });

  it("omits the workout row when no session was missed", () => {
    const balance = calculateActivityBalance({
      checkIn: { day, steps: 12000, workoutStatus: "done" },
      plan,
      weightKg,
    });
    const result = describeActivityBalance({ balance, steps: 12000, plan, weightKg });
    expect(result.workout).toBeNull();
    expect(result.steps!.kcal).toBeGreaterThan(0);
    expect(result.rawKcal).toBe(result.steps!.kcal);
  });

  it("omits the step row when steps were never logged", () => {
    const result = breakdownFor(undefined);
    expect(result.steps).toBeNull();
    expect(result.rawKcal).toBe(result.workout!.kcal);
  });
});
