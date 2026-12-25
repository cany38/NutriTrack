import { describe, expect, it } from "vitest";
import { formatGrams, formatKcal, roundToSingleDecimal, sanitizeDecimalInput } from "./format";

describe("sanitizeDecimalInput", () => {
  it("converts comma to dot", () => {
    expect(sanitizeDecimalInput("6,2")).toBe("6.2");
  });

  it("keeps at most one decimal place", () => {
    expect(sanitizeDecimalInput("11.55")).toBe("11.5");
    expect(sanitizeDecimalInput("2222.222222222222222222")).toBe("2222.2");
  });

  it("allows whole numbers and a trailing dot", () => {
    expect(sanitizeDecimalInput("10")).toBe("10");
    expect(sanitizeDecimalInput("10.")).toBe("10.");
  });

  it("strips non numeric characters", () => {
    expect(sanitizeDecimalInput("1a2b3")).toBe("123");
  });

  it("returns empty string for empty input", () => {
    expect(sanitizeDecimalInput("")).toBe("");
  });
});

describe("roundToSingleDecimal", () => {
  it("removes floating point noise without adding a trailing decimal", () => {
    expect(roundToSingleDecimal(31.59999999999991)).toBe(31.6);
    expect(roundToSingleDecimal(1105.0000000000002)).toBe(1105);
    expect(roundToSingleDecimal(6.3 + 1.3 + 1.2)).toBe(8.8);
  });
});

describe("formatGrams", () => {
  it("hides binary noise from summed macros", () => {
    expect(formatGrams(8.799999999999999)).toBe("8.8");
    expect(formatGrams(5.199999999999999)).toBe("5.2");
    expect(formatGrams(18.2)).toBe("18.2");
    expect(formatGrams(72)).toBe("72");
  });
});

describe("formatKcal", () => {
  it("keeps calorie badges as whole numbers", () => {
    expect(formatKcal(151)).toBe("151");
    expect(formatKcal(151.6)).toBe("152");
  });
});
