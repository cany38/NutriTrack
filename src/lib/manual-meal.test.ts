import { describe, expect, it } from "vitest";
import { buildManualEntry } from "./manual-meal";

const base = {
  profileId: "p1",
  day: "2026-12-25",
  name: "Lentil soup",
  calories: 420,
  proteinG: 22.4,
  carbsG: 54.26,
  fatG: 11,
  id: "entry-1",
  createdAt: "2026-12-25T10:00:00.000Z",
};

describe("buildManualEntry", () => {
  it("builds a single item entry with rounded macros", () => {
    const result = buildManualEntry(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry).toMatchObject({
      id: "entry-1",
      profileId: "p1",
      day: "2026-12-25",
      mealName: "Lentil soup",
      totalCalories: 420,
      totalProteinG: 22.4,
      totalCarbsG: 54.3,
      totalFatG: 11,
      modelUsed: "manual",
    });
    expect(result.entry.items).toHaveLength(1);
    expect(result.entry.items[0]).toMatchObject({ name: "Lentil soup", calories: 420, confidence: "high" });
  });

  it("trims the meal name and accepts zero macros", () => {
    const result = buildManualEntry({ ...base, name: "  Apple  ", proteinG: 0, carbsG: 0, fatG: 0 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.entry.mealName).toBe("Apple");
  });

  it("rejects a missing name", () => {
    expect(buildManualEntry({ ...base, name: "   " })).toEqual({ ok: false, error: "manual.error.name" });
  });

  it("rejects calories that are zero, negative or not finite", () => {
    for (const calories of [0, -10, Number.NaN]) {
      expect(buildManualEntry({ ...base, calories })).toEqual({ ok: false, error: "manual.error.calories" });
    }
  });

  it("rejects negative or oversized macros", () => {
    expect(buildManualEntry({ ...base, proteinG: -1 })).toEqual({ ok: false, error: "manual.error.macros" });
    expect(buildManualEntry({ ...base, fatG: 5000 })).toEqual({ ok: false, error: "manual.error.macros" });
    expect(buildManualEntry({ ...base, carbsG: Number.NaN })).toEqual({ ok: false, error: "manual.error.macros" });
  });
});
