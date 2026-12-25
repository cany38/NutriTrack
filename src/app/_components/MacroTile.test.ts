import { describe, expect, it } from "vitest";
import { formatGrams, getMacroProgress } from "./MacroTile";

describe("formatGrams", () => {
  it("removes floating point noise", () => {
    expect(formatGrams(31.80000000000001)).toBe("31.8");
  });

  it("keeps whole gram values clean", () => {
    expect(formatGrams(162)).toBe("162");
  });
});

describe("getMacroProgress", () => {
  it("fills the bar and marks the macro as over target", () => {
    expect(getMacroProgress(84, 51)).toEqual({
      rawPercent: 165,
      fillPercent: 100,
      remaining: -33,
      isOver: true,
    });
  });

  it("keeps the regular proportional fill below target", () => {
    expect(getMacroProgress(130.2, 162)).toEqual({
      rawPercent: 80,
      fillPercent: 80,
      remaining: 31.8,
      isOver: false,
    });
  });
});
