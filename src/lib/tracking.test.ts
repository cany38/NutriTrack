import { describe, expect, it } from "vitest";
import {
  calculateTargetCalories,
  CALORIE_TOLERANCE_KCAL,
  calculateOveragePenaltyKcal,
  calorieDayStatus,
  calculateWeeklyAdherence,
  calculateWeightTrend,
  carryoversEqual,
  distributePenalty,
  estimateTargetDate,
  getFoodCarryoverForDay,
  MAX_CARRYOVER_KCAL,
  MIN_CARRYOVER_KCAL,
  shouldOfferCarryover,
  getLatestMeasurement,
  getMeasurementReminder,
  getTrendMismatchRecommendation,
  getWeeklyRateKg,
  isFutureMeasurementDate,
  reconcilePenaltyCarryovers,
  stampEntryBaseTargets,
} from "./tracking";

describe("diet tracking calculations", () => {
  it("maps goal and aggressiveness to the approved weekly rates", () => {
    expect(getWeeklyRateKg("lose", "light")).toBe(0.5);
    expect(getWeeklyRateKg("lose", "moderate")).toBe(0.75);
    expect(getWeeklyRateKg("lose", "aggressive")).toBe(1);
    expect(getWeeklyRateKg("gain", "light")).toBe(0.15);
    expect(getWeeklyRateKg("gain", "moderate")).toBe(0.25);
    expect(getWeeklyRateKg("gain", "aggressive")).toBe(0.4);
    expect(getWeeklyRateKg("maintain", "aggressive")).toBe(0);
  });

  it("calculates calorie targets with sex minimums and a capped gain surplus", () => {
    expect(calculateTargetCalories({ tdee: 1800, sex: "female", goal: "lose", aggressiveness: "moderate" })).toBe(1200);
    expect(calculateTargetCalories({ tdee: 3000, sex: "male", goal: "gain", aggressiveness: "aggressive" })).toBe(3440);
    expect(calculateTargetCalories({ tdee: 2200, sex: "male", goal: "maintain", aggressiveness: "light" })).toBe(2200);
  });

  it("measures seven-day adherence according to the goal", () => {
    const days = [
      { day: "2026-08-10", consumedCalories: 1900 }, { day: "2026-08-11", consumedCalories: 2000 },
      { day: "2026-08-12", consumedCalories: 2100 }, { day: "2026-08-13", consumedCalories: 2200 },
      { day: "2026-08-14", consumedCalories: 1800 }, { day: "2026-08-15", consumedCalories: 2000 },
      { day: "2026-08-16", consumedCalories: 1950 },
    ];
    expect(calculateWeeklyAdherence(days, 2000, "lose")).toBeCloseTo(98.02, 1);
    expect(calculateWeeklyAdherence(days, 2000, "gain")).toBeCloseTo(97.5, 1);
    expect(calculateWeeklyAdherence(days, 2000, "maintain")).toBeCloseTo(95.35, 1);
    expect(calculateWeeklyAdherence(days.slice(0, 6), 2000, "lose")).toBeNull();
  });

  it("does not treat missing food logs as compliant deficit days", () => {
    const days = Array.from({ length: 7 }, (_, index) => ({
      day: `2026-08-${String(index + 10).padStart(2, "0")}`,
      consumedCalories: null,
    }));
    expect(calculateWeeklyAdherence(days, 2000, "lose")).toBeNull();
    const partiallyLogged = days.map((day, index) => index < 4 ? { ...day, consumedCalories: 1900 } : day);
    expect(calculateWeeklyAdherence(partiallyLogged, 2000, "lose")).toBeCloseTo((4 / 7) * 100, 5);
  });

  it("penalizes over restriction and excess magnitude", () => {
    const daysLose = Array.from({ length: 7 }, (_, i) => ({ day: `2026-08-${String(i + 10).padStart(2, "0")}`, consumedCalories: i === 0 ? 1200 : 1900 }));
    expect(calculateWeeklyAdherence(daysLose, 2000, "lose")!).toBeLessThan(100);
    expect(calculateWeeklyAdherence(daysLose, 2000, "lose")!).toBeGreaterThan((6 / 7) * 100);
    const daysGain = Array.from({ length: 7 }, () => ({ day: "2026-08-10", consumedCalories: 3000 }));
    const gainScore = calculateWeeklyAdherence(daysGain.map((d, i) => ({ day: `2026-08-${String(i + 10).padStart(2, "0")}`, consumedCalories: 3000 })), 2000, "gain")!;
    expect(gainScore).toBeLessThan(100);
  });

  it("returns a weekly linear weight trend and handles insufficient measurements", () => {
    expect(calculateWeightTrend([])).toBeNull();
    expect(calculateWeightTrend([{ date: "2026-08-01", weightKg: 80 }])).toBeNull();
    expect(calculateWeightTrend([
      { date: "2026-08-01", weightKg: 80 }, { date: "2026-08-08", weightKg: 79 },
      { date: "2026-08-15", weightKg: 78 },
    ])).toBeCloseTo(-1, 5);
  });

  it("estimates a target date from trend or planned rate", () => {
    expect(estimateTargetDate(80, 76, -1)).toBe("2026-08-29");
    expect(estimateTargetDate(80, 76, null, 0.5, "2026-08-01")).toBe("2026-09-26");
    expect(estimateTargetDate(80, 80, -1)).toBeNull();
  });

  it("flags stale measurements and reports trend mismatch without changing targets", () => {
    expect(getMeasurementReminder("2026-08-01", "2026-08-08")).toBe(true);
    expect(getMeasurementReminder("2026-08-02", "2026-08-08")).toBe(false);
    expect(getTrendMismatchRecommendation("lose", -0.1, 0.75)).toEqual({
      mismatch: true,
      message: expect.any(String),
      kind: "slower",
      strongAdherence: false,
    });
    expect(getTrendMismatchRecommendation("lose", 0.3, 0.75, 85).kind).toBe("wrongDirection");
    expect(getTrendMismatchRecommendation("gain", 0.9, 0.25).kind).toBe("faster");
    expect(getTrendMismatchRecommendation("lose", -0.8, 0.75).mismatch).toBe(false);
    expect(getTrendMismatchRecommendation("maintain", 0.2, 0).mismatch).toBe(false);
    expect(getTrendMismatchRecommendation("lose", 0.3, 0.75, 85).message).toMatch(/trending up/);
    expect(getTrendMismatchRecommendation("lose", -1.5, 0.75).message).toMatch(/faster/);
    expect(getTrendMismatchRecommendation("lose", -0.2, 0.75, 85).message).toMatch(/Consider a lower target/);
    expect(getTrendMismatchRecommendation("lose", -0.2, 0.75, 50).message).toMatch(/Check your food logging/);
  });

  it("limits weight trend to the last window when requested", () => {
    const ms = [
      { date: "2026-08-01", weightKg: 90 },
      { date: "2026-08-02", weightKg: 89 },
      { date: "2026-09-10", weightKg: 80 },
      { date: "2026-09-17", weightKg: 79 },
    ];
    const all = calculateWeightTrend(ms);
    const recent = calculateWeightTrend(ms, 28);
    expect(recent).toBeCloseTo(-1, 1);
    expect(all).not.toBeCloseTo(recent!, 1);
  });

  it("blocks future measurement dates", () => {
    expect(isFutureMeasurementDate("2026-08-22", "2026-08-21")).toBe(true);
    expect(isFutureMeasurementDate("2026-08-21", "2026-08-21")).toBe(false);
    expect(isFutureMeasurementDate("2026-08-20", "2026-08-21")).toBe(false);
  });

  it("picks the latest date regardless of insertion order", () => {
    const outOfOrder = [
      { date: "2026-08-21", weightKg: 78 },
      { date: "2026-08-10", weightKg: 80 },
    ];
    expect(getLatestMeasurement(outOfOrder)).toEqual({ date: "2026-08-21", weightKg: 78 });
    const reversed = [
      { date: "2026-08-10", weightKg: 80 },
      { date: "2026-08-21", weightKg: 78 },
    ];
    expect(getLatestMeasurement(reversed)).toEqual({ date: "2026-08-21", weightKg: 78 });
    expect(getLatestMeasurement([])).toBeNull();
  });

  it("pays a 1518 kcal penalty off at full depth instead of thinning it", () => {
    // 1805 base against the 500 kcal floor leaves 1305 of room a day, so the
    // debt takes the first day right down to the floor and the remaining 213
    // lands the day after. Two days, not a week of shaved targets.
    expect(distributePenalty({
      penaltyKcal: 1518,
      startDay: "2026-08-24",
      baseTarget: 1805,
    })).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: undefined },
      { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: undefined },
    ]);
    const reconciled = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 3323 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    // Nothing is forgiven for sitting in the list, so the stored schedule is
    // the same two days.
    expect(reconciled).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: "2026-08-23" },
      { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
    ]);
  });

  it("settles one heavy day on the next day rather than across a week", () => {
    // The reported case: 1500 base, a 2408 kcal day, 908 kcal over. The floor
    // leaves 1000 kcal of room tomorrow, so the whole debt is repaid there and
    // every later day is untouched.
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-09-06", totalCalories: 2408 }],
      today: "2026-09-07",
      baseTargetKcal: 1500,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(schedule).toEqual([
      { forDay: "2026-09-07", adjustmentKcal: -908, sourceDay: "2026-09-06" },
    ]);
    expect(1500 + schedule[0].adjustmentKcal).toBe(592);
  });

  it("takes a 900 kcal penalty on a 1250 kcal base to the floor, then stops", () => {
    // 1250 base leaves 750 kcal of room above the floor, so the first day goes
    // to 500 and the leftover 150 puts the second day at 1100. Day three is
    // already clear.
    expect(distributePenalty({
      penaltyKcal: 900,
      startDay: "2026-09-08",
      baseTarget: 1250,
    })).toEqual([
      { forDay: "2026-09-08", adjustmentKcal: -750, sourceDay: undefined },
      { forDay: "2026-09-09", adjustmentKcal: -150, sourceDay: undefined },
    ]);
  });

  it("continues for as many days as needed without breaking the calorie floor", () => {
    const schedule = distributePenalty({
      penaltyKcal: 1305 * 16 + 1,
      startDay: "2026-08-24",
      baseTarget: 1805,
    });
    // 1305 kcal of room a day, so 16 full days plus 1 kcal on the 17th.
    expect(schedule).toHaveLength(17);
    expect(schedule.every((item) => 1805 + item.adjustmentKcal >= 500)).toBe(true);
    expect(schedule.every((item) => Math.abs(item.adjustmentKcal) <= 1305)).toBe(true);
    expect(schedule.reduce((sum, item) => sum + Math.abs(item.adjustmentKcal), 0)).toBe(1305 * 16 + 1);
  });

  it("moves a new penalty to the next date when a day already used its daily share", () => {
    expect(distributePenalty({
      penaltyKcal: 213,
      startDay: "2026-08-24",
      baseTarget: 1805,
      sourceDay: "2026-08-23",
      existing: [{ forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: "2026-08-22" }],
    })).toEqual([
      { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
    ]);
  });

  it("adds every carryover stored for the same date", () => {
    expect(getFoodCarryoverForDay({
      calorieCarryovers: [
        { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
        { forDay: "2026-08-25", adjustmentKcal: -400, sourceDay: "2026-08-24" },
      ],
    }, "2026-08-25")).toBe(-613);
  });

  it("repairs the main profile schedule from the 23 August overage", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 3323 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: "2026-08-23" },
      { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
    ]);
    expect(carryoversEqual(schedule, reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 3323 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: schedule,
      goal: "lose",
    }))).toBe(true);
  });

  it("counts a day's caffeine allowance before it decides there was an overage", () => {
    // 1805 target + 30 kcal of caffeine room leaves 1935 exactly on the tolerance edge.
    const withCaffeine = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 1935 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
      caffeineAllowanceByDay: new Map([["2026-08-23", 30]]),
    });
    expect(withCaffeine).toEqual([]);

    const withoutCaffeine = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 1935 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(withoutCaffeine).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -130, sourceDay: "2026-08-23" },
    ]);
  });

  it("still penalises an overage that outgrows the caffeine allowance", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 2200 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
      caffeineAllowanceByDay: new Map([["2026-08-23", 30]]),
    });
    expect(schedule).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -365, sourceDay: "2026-08-23" },
    ]);
  });

  it("removes a linked penalty when the food that caused it is deleted", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-24", totalCalories: 1000 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [
        { forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: "2026-08-23" },
        { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
      ],
      goal: "lose",
    });

    expect(schedule).toEqual([]);
  });

  it("migrates old unlinked penalties and removes them after their food is deleted", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-24", totalCalories: 1000 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [
        { forDay: "2026-08-24", adjustmentKcal: -1305 },
        { forDay: "2026-08-25", adjustmentKcal: -213 },
      ],
      goal: "lose",
    });

    expect(schedule).toEqual([]);
  });

  it("rebuilds a smaller penalty when only part of an overage is deleted", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [
        { day: "2026-08-23", totalCalories: 2200 },
        { day: "2026-08-24", totalCalories: 1000 },
      ],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [
        { forDay: "2026-08-24", adjustmentKcal: -1305, sourceDay: "2026-08-23" },
        { forDay: "2026-08-25", adjustmentKcal: -213, sourceDay: "2026-08-23" },
      ],
      goal: "lose",
    });

    // 395 over the 1805 target: past the band, so the whole 395 counts
    expect(schedule).toEqual([
      { forDay: "2026-08-24", adjustmentKcal: -395, sourceDay: "2026-08-23" },
    ]);
  });

  it("preserves additions and completed historical penalties while rebuilding future penalties", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [
        { forDay: "2026-08-23", adjustmentKcal: -100 },
        { forDay: "2026-08-25", adjustmentKcal: 200 },
      ],
      goal: "lose",
    });

    expect(schedule).toEqual([
      { forDay: "2026-08-23", adjustmentKcal: -100 },
      { forDay: "2026-08-25", adjustmentKcal: 200 },
    ]);
  });

  it("does not mint new debt when base is eaten on an already penalized day", () => {
    // 1500 base leaves exactly 1000 kcal of room above the floor, so the 1000
    // kcal binge is repaid in one day that lands right on 500.
    const afterBinge = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-09-04", totalCalories: 2500 }],
      today: "2026-09-05",
      baseTargetKcal: 1500,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(afterBinge).toEqual([
      { forDay: "2026-09-05", adjustmentKcal: -1000, sourceDay: "2026-09-04" },
    ]);

    const afterNormalDay = reconcilePenaltyCarryovers({
      entries: [
        { day: "2026-09-04", totalCalories: 2500 },
        { day: "2026-09-05", totalCalories: 1500 },
      ],
      today: "2026-09-06",
      baseTargetKcal: 1500,
      existingFoodCarryovers: afterBinge,
      goal: "lose",
    });
    // The normal day adds no sourceDay of its own. Old debt only reschedules
    // its unpaid remainder forward and the total never grows past 1000.
    expect(afterNormalDay.every((item) => item.sourceDay === "2026-09-04")).toBe(true);
    expect(afterNormalDay.reduce((sum, item) => sum + Math.abs(item.adjustmentKcal), 0)).toBe(1000);
  });

  it("does not turn finished diet break days into debt when the target drops", () => {
    // Two weeks eaten at a 2500 kcal maintenance target, then back to 1800.
    const entries = Array.from({ length: 14 }, (_, index) => ({
      day: `2026-09-${String(10 + index).padStart(2, "0")}`,
      totalCalories: 2500,
      baseTargetKcal: 2500,
    }));
    expect(reconcilePenaltyCarryovers({
      entries,
      today: "2026-09-24",
      baseTargetKcal: 1800,
      existingFoodCarryovers: [],
      goal: "lose",
    })).toEqual([]);
  });

  it("scores a finished day against the most generous target it carried", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [
        { day: "2026-09-04", totalCalories: 1200, baseTargetKcal: 1500 },
        { day: "2026-09-04", totalCalories: 1300, baseTargetKcal: 1600 },
      ],
      today: "2026-09-05",
      baseTargetKcal: 1400,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(schedule).toEqual([
      { forDay: "2026-09-05", adjustmentKcal: -900, sourceDay: "2026-09-04" },
    ]);
  });

  it("scores today against the live target, not the stamp", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-09-05", totalCalories: 2000, baseTargetKcal: 2500 }],
      today: "2026-09-05",
      baseTargetKcal: 1500,
      existingFoodCarryovers: [],
      goal: "lose",
    });
    expect(schedule.reduce((sum, item) => sum + item.adjustmentKcal, 0)).toBe(-500);
  });

  it("still counts a bonus when scoring an overage", () => {
    const schedule = reconcilePenaltyCarryovers({
      entries: [{ day: "2026-09-04", totalCalories: 1700 }],
      today: "2026-09-05",
      baseTargetKcal: 1500,
      existingFoodCarryovers: [{ forDay: "2026-09-04", adjustmentKcal: 200 }],
      goal: "lose",
    });
    expect(schedule.filter((item) => item.forDay >= "2026-09-05")).toEqual([]);
  });
});

describe("stampEntryBaseTargets", () => {
  const entries = [
    { day: "2026-09-03", baseTargetKcal: 2500 },
    { day: "2026-09-04" },
    { day: "2026-09-05", baseTargetKcal: 1700 },
    { day: "2026-09-06", baseTargetKcal: 1800 },
  ];

  it("freezes finished days and keeps today and later on the live target", () => {
    expect(stampEntryBaseTargets(entries, "2026-09-05", 1800)).toEqual([
      { day: "2026-09-03", baseTargetKcal: 2500 },
      { day: "2026-09-04", baseTargetKcal: 1800 },
      { day: "2026-09-05", baseTargetKcal: 1800 },
      { day: "2026-09-06", baseTargetKcal: 1800 },
    ]);
  });

  it("reports nothing to write once every entry is current", () => {
    const stamped = stampEntryBaseTargets(entries, "2026-09-05", 1800)!;
    expect(stampEntryBaseTargets(stamped, "2026-09-05", 1800)).toBeNull();
  });

  it("ignores a target that is not a usable number", () => {
    expect(stampEntryBaseTargets(entries, "2026-09-05", Number.NaN)).toBeNull();
  });
});

describe("daily calorie tolerance", () => {
  it("treats a small miss in either direction as on target", () => {
    expect(calculateOveragePenaltyKcal(2100, 2000)).toBe(0);
    expect(calculateOveragePenaltyKcal(2000, 2000)).toBe(0);
    expect(calculateOveragePenaltyKcal(1900, 2000)).toBe(0);
    expect(calculateOveragePenaltyKcal(1500, 2000)).toBe(0);
  });

  it("charges the whole overage once the day is past the band", () => {
    expect(calculateOveragePenaltyKcal(2100, 2000)).toBe(0);
    expect(calculateOveragePenaltyKcal(2101, 2000)).toBe(101);
    expect(calculateOveragePenaltyKcal(2150, 2000)).toBe(150);
    expect(calculateOveragePenaltyKcal(2500, 2000)).toBe(500);
  });

  it("exposes the band as a tunable constant", () => {
    expect(CALORIE_TOLERANCE_KCAL).toBe(100);
    expect(calculateOveragePenaltyKcal(2150, 2000, 0)).toBe(150);
    expect(calculateOveragePenaltyKcal(2150, 2000, 150)).toBe(0);
    expect(calculateOveragePenaltyKcal(2150, 2000, 200)).toBe(0);
  });

  it("raises no carryover at all for a day inside the band", () => {
    expect(reconcilePenaltyCarryovers({
      entries: [{ day: "2026-08-23", totalCalories: 1900 }],
      today: "2026-08-24",
      baseTargetKcal: 1805,
      existingFoodCarryovers: [],
      goal: "lose",
    })).toEqual([]);
  });
});

describe("how a day reads against its target", () => {
  const T = 2000;

  it("flags nothing when the day lands inside the band", () => {
    for (const consumed of [1900, 1950, 2000, 2050, 2100]) {
      const status = calorieDayStatus(consumed, T);
      expect(status.isPenalized).toBe(false);
      expect(status.penaltyKcal).toBe(0);
    }
  });

  it("explains a small miss in either direction but not a large deficit", () => {
    expect(calorieDayStatus(2060, T).isWithinTolerance).toBe(true);
    expect(calorieDayStatus(1940, T).isWithinTolerance).toBe(true);
    expect(calorieDayStatus(1900, T).isWithinTolerance).toBe(true);
    // a real deficit is normal progress, never labelled as a tolerated miss
    expect(calorieDayStatus(1400, T).isWithinTolerance).toBe(false);
    // exactly on target needs no explanation at all
    expect(calorieDayStatus(T, T).isWithinTolerance).toBe(false);
  });

  it("separates being over from being penalised", () => {
    const grazed = calorieDayStatus(2060, T);
    expect(grazed.isOver).toBe(true);
    expect(grazed.isPenalized).toBe(false);

    const overshot = calorieDayStatus(2300, T);
    expect(overshot.isOver).toBe(true);
    expect(overshot.isPenalized).toBe(true);
    expect(overshot.penaltyKcal).toBe(300);
    expect(overshot.differenceKcal).toBe(300);
  });

  it("removes floating point noise from the displayed difference", () => {
    expect(calorieDayStatus(1105.4, 1137).differenceKcal).toBe(31.6);
  });
});

describe("shouldOfferCarryover", () => {
  const base = {
    isToday: true,
    loggedMealCount: 3,
    consumedKcal: 800,
    targetKcal: 1000,
    existingTomorrowCarryoverKcal: 0,
    dismissedForDay: false,
  };

  it("offers when the shortfall sits inside the band", () => {
    expect(shouldOfferCarryover(base)).toBe(true);
  });

  it("stays quiet for a shortfall too small to be worth a decision", () => {
    expect(shouldOfferCarryover({ ...base, consumedKcal: 932 })).toBe(false);
  });

  it("offers exactly at the lower bound", () => {
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1000 - MIN_CARRYOVER_KCAL })).toBe(true);
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1000 - MIN_CARRYOVER_KCAL + 1 })).toBe(false);
  });

  it("stays quiet for a shortfall large enough to look like a missed meal log", () => {
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1000 - MAX_CARRYOVER_KCAL - 1 })).toBe(false);
  });

  it("offers exactly at the upper bound", () => {
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1000 - MAX_CARRYOVER_KCAL })).toBe(true);
  });

  it("never offers when the target was met or exceeded", () => {
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1000 })).toBe(false);
    expect(shouldOfferCarryover({ ...base, consumedKcal: 1300 })).toBe(false);
  });

  it("only offers for the day in progress", () => {
    expect(shouldOfferCarryover({ ...base, isToday: false })).toBe(false);
  });

  it("does not offer before anything is logged", () => {
    expect(shouldOfferCarryover({ ...base, loggedMealCount: 0 })).toBe(false);
  });

  it("does not stack a second carryover on to tomorrow", () => {
    expect(shouldOfferCarryover({ ...base, existingTomorrowCarryoverKcal: 150 })).toBe(false);
  });

  it("respects a dismissal for the day", () => {
    expect(shouldOfferCarryover({ ...base, dismissedForDay: true })).toBe(false);
  });
});
