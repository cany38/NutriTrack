import { describe, expect, it } from "vitest";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODEL_SHORT_LABELS, GEMINI_MODELS, geminiQuotaDayISO, nextGeminiQuotaReset } from "./gemini-models";

describe("Gemini model cascade", () => {
  it("starts at 4 Hydrogen and offers 100 requests a day across five models", () => {
    expect(GEMINI_MODELS[0]).toBe("gemini-4-hydrogen");
    expect(GEMINI_MODELS).toHaveLength(5);
    expect(GEMINI_MODELS.length * DAILY_MODEL_SCAN_LIMIT).toBe(100);
    expect(GEMINI_MODEL_SHORT_LABELS["gemini-4-hydrogen"]).toBe("4.0");
  });
});

describe("Gemini quota calendar", () => {
  it("changes day at midnight Pacific time during daylight saving time", () => {
    expect(geminiQuotaDayISO(new Date("2026-08-22T06:59:59.000Z"))).toBe("2026-08-21");
    expect(geminiQuotaDayISO(new Date("2026-08-22T07:00:00.000Z"))).toBe("2026-08-22");
    expect(nextGeminiQuotaReset(new Date("2026-08-22T06:00:00.000Z")).toISOString()).toBe("2026-08-22T07:00:00.000Z");
  });

  it("changes day at midnight Pacific time during standard time", () => {
    expect(geminiQuotaDayISO(new Date("2026-01-22T07:59:59.000Z"))).toBe("2026-01-21");
    expect(geminiQuotaDayISO(new Date("2026-01-22T08:00:00.000Z"))).toBe("2026-01-22");
    expect(nextGeminiQuotaReset(new Date("2026-01-22T07:00:00.000Z")).toISOString()).toBe("2026-01-22T08:00:00.000Z");
  });
});
