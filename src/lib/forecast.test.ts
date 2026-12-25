import { describe, expect, it } from "vitest";
import { countDeficitWeeks, deficitPhaseStartDay, generateForecastWithFixedBreaks, generateLogarithmicForecast, getNextBreakRemaining, getValidForecastRevision } from "./forecast";

describe("getValidForecastRevision", () => {
  const revision = { anchorDay: "2026-08-23", weightKg: 77.2, bodyFatPercent: 18, firstBreakAfterWeeks: 4 };

  it("keeps a revision whose anchor measurement still matches", () => {
    expect(getValidForecastRevision(revision, [{ date: "2026-08-23", weightKg: 77.2, bodyFatPercent: 18 }])).toBe(revision);
  });

  it("rejects a revision after its anchor measurement is deleted", () => {
    expect(getValidForecastRevision(revision, [{ date: "2026-08-21", weightKg: 77.4, bodyFatPercent: 18.1 }])).toBeUndefined();
  });

  it("rejects a revision after its anchor weight changes", () => {
    expect(getValidForecastRevision(revision, [{ date: "2026-08-23", weightKg: 76.8, bodyFatPercent: 18 }])).toBeUndefined();
  });

  it("rejects a revision after its anchor body fat changes", () => {
    expect(getValidForecastRevision(revision, [{ date: "2026-08-23", weightKg: 77.2, bodyFatPercent: 17.5 }])).toBeUndefined();
  });
});

describe("generateLogarithmicForecast", () => {
  it("starts at start value and approaches target logarithmically", () => {
    const points = generateLogarithmicForecast({
      startValue: 80,
      targetValue: 70,
      weeklyRate: 0.75,
      startDate: "2026-08-21",
    });
    expect(points[0].value).toBeCloseTo(80, 2);
    expect(points[points.length - 1].value).toBeCloseTo(70, 2);
    const firstWeekDrop = points[0].value - points[1].value;
    const fourthWeekDrop = points[3].value - points[4].value;
    expect(firstWeekDrop).toBeGreaterThan(fourthWeekDrop);
    expect(firstWeekDrop).toBeGreaterThan(0.6);
    expect(firstWeekDrop).toBeLessThan(1.8);
    expect(Math.abs(points[points.length - 1].value - 70)).toBeLessThan(0.01);
  });

  it("handles weight gain with same logarithmic shape", () => {
    const points = generateLogarithmicForecast({
      startValue: 70,
      targetValue: 75,
      weeklyRate: 0.25,
      startDate: "2026-08-21",
    });
    expect(points[0].value).toBeCloseTo(70, 2);
    expect(points[1].value).toBeGreaterThan(70);
    const firstGain = points[1].value - points[0].value;
    expect(firstGain).toBeGreaterThan(0.25);
    expect(firstGain).toBeLessThan(0.6);
  });

  it("returns single point when start equals target or rate is zero", () => {
    const same = generateLogarithmicForecast({
      startValue: 70,
      targetValue: 70,
      weeklyRate: 0.75,
      startDate: "2026-08-21",
    });
    expect(same).toHaveLength(1);
    const zeroRate = generateLogarithmicForecast({
      startValue: 80,
      targetValue: 70,
      weeklyRate: 0,
      startDate: "2026-08-21",
    });
    expect(zeroRate).toHaveLength(1);
  });

  it("inserts fixed 2 week breaks every 8 deficit weeks", () => {
    const { points, breaks } = generateForecastWithFixedBreaks({
      startValue: 90,
      targetValue: 75,
      weeklyRate: 0.75,
      startDate: "2026-08-21",
      breakEveryWeeks: 8,
      breakWeeks: 2,
    });
    expect(breaks.length).toBeGreaterThan(0);
    expect(breaks[0].startOffset).toBe(56);
    expect(breaks[0].endOffset - breaks[0].startOffset).toBe(14);
    expect(points[8].value).toBe(points[9].value);
    expect(points[9].value).toBe(points[10].value);
    expect(points[11].value).toBeLessThan(points[10].value);
    const last = points[points.length - 1];
    expect(last.value).toBeCloseTo(75, 1);
  });
});

describe("deficitPhaseStartDay", () => {
  it("returns null when nothing has been logged", () => {
    expect(deficitPhaseStartDay([], "2026-08-21")).toBeNull();
    expect(deficitPhaseStartDay([{ day: "2026-08-01", calories: 0 }], "2026-08-21")).toBeNull();
  });

  it("anchors to the first logged day of the run, however sparse the run is", () => {
    const intakes = [
      { day: "2026-06-01", calories: 1800 },
      { day: "2026-06-14", calories: 1800 },
      { day: "2026-07-02", calories: 1800 },
      { day: "2026-07-20", calories: 1800 },
      { day: "2026-08-05", calories: 1800 },
      { day: "2026-08-20", calories: 1800 },
    ];
    // Every gap here is under three weeks, so it is all one phase.
    expect(deficitPhaseStartDay(intakes, "2026-08-21")).toBe("2026-06-01");
  });

  it("restarts the phase after a gap of three weeks or more", () => {
    const intakes = [
      { day: "2026-05-01", calories: 1800 },
      { day: "2026-05-10", calories: 1800 },
      { day: "2026-08-01", calories: 1800 },
      { day: "2026-08-15", calories: 1800 },
    ];
    expect(deficitPhaseStartDay(intakes, "2026-08-21")).toBe("2026-08-01");
  });

  it("ignores days logged after the date being asked about", () => {
    const intakes = [
      { day: "2026-08-19", calories: 1800 },
      { day: "2026-09-30", calories: 1800 },
    ];
    expect(deficitPhaseStartDay(intakes, "2026-08-21")).toBe("2026-08-19");
  });

  it("clamps the phase forward past a finished diet break", () => {
    const intakes = Array.from({ length: 60 }, (_, index) => ({
      day: new Date(Date.parse("2026-06-23T00:00:00.000Z") + index * 86400000).toISOString().slice(0, 10),
      calories: 1800,
    }));
    expect(deficitPhaseStartDay(intakes, "2026-08-21", { notBefore: "2026-08-10" })).toBe("2026-08-10");
  });
});

describe("countDeficitWeeks", () => {
  it("counts full calendar weeks since the phase started", () => {
    const intakes = ["2026-06-26", "2026-07-10", "2026-07-24", "2026-08-07", "2026-08-20"].map((day) => ({
      day,
      calories: 1800,
    }));
    expect(countDeficitWeeks(intakes, "2026-08-21")).toBe(8);
    expect(countDeficitWeeks([], "2026-08-21")).toBe(0);
  });

  it("does not care how many days of the week were logged", () => {
    const dense = Array.from({ length: 57 }, (_, index) => ({
      day: new Date(Date.parse("2026-06-26T00:00:00.000Z") + index * 86400000).toISOString().slice(0, 10),
      calories: 1800,
    }));
    const sparse = ["2026-06-26", "2026-07-10", "2026-07-24", "2026-08-07", "2026-08-10"].map((day) => ({
      day,
      calories: 1800,
    }));
    expect(countDeficitWeeks(sparse, "2026-08-21")).toBe(countDeficitWeeks(dense, "2026-08-21"));
  });
});

describe("getNextBreakRemaining", () => {
  it("keeps a due maintenance period due once the eighth week is reached", () => {
    expect(getNextBreakRemaining(7, 8)).toBe(1);
    expect(getNextBreakRemaining(8, 8)).toBe(0);
    expect(getNextBreakRemaining(9, 8)).toBe(0);
  });
});
