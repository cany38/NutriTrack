import { describe, expect, it } from "vitest";
import { buildGeminiNotification, shouldSendNotification, type GeminiTaskKind } from "./notifications";

describe("gemini notification content", () => {
  it("titles each finished task by kind", () => {
    expect(buildGeminiNotification({ kind: "meal", ok: true }).title).toBe("Meal estimate ready");
    expect(buildGeminiNotification({ kind: "recipe", ok: true }).title).toBe("Recipe ready");
    expect(buildGeminiNotification({ kind: "workout", ok: true }).title).toBe("Workout ready");
    expect(buildGeminiNotification({ kind: "workout", ok: false }).title).toBe("Workout failed");
  });

  it("uses the caller detail as the body and falls back when there is none", () => {
    expect(buildGeminiNotification({ kind: "recipe", ok: true, detail: "Lentil soup, 420 kcal" }).body)
      .toBe("Lentil soup, 420 kcal");
    expect(buildGeminiNotification({ kind: "recipe", ok: true, detail: "   " }).body)
      .toContain("Open NutriTrack");
    expect(buildGeminiNotification({ kind: "meal", ok: false }).body)
      .toContain("could not estimate");
  });

  it("truncates a long detail so the notification stays readable", () => {
    const body = buildGeminiNotification({ kind: "meal", ok: true, detail: "x".repeat(400) }).body;
    expect(body).toHaveLength(160);
  });

  it("tags one notification per kind so a rerun replaces its own card", () => {
    const kinds: GeminiTaskKind[] = ["meal", "recipe", "workout"];
    const tags = kinds.map((kind) => buildGeminiNotification({ kind, ok: true }).tag);
    expect(new Set(tags).size).toBe(3);
    expect(buildGeminiNotification({ kind: "meal", ok: true }).tag)
      .toBe(buildGeminiNotification({ kind: "meal", ok: false }).tag);
  });
});

describe("when a notification is sent", () => {
  const base = { enabled: true, permission: "granted", visibility: "hidden" } as const;

  it("sends only when enabled, permitted and the tab is away", () => {
    expect(shouldSendNotification(base)).toBe(true);
  });

  it("stays silent while the user is looking at the result", () => {
    expect(shouldSendNotification({ ...base, visibility: "visible" })).toBe(false);
  });

  it("stays silent without the preference or the browser permission", () => {
    expect(shouldSendNotification({ ...base, enabled: false })).toBe(false);
    expect(shouldSendNotification({ ...base, permission: "default" })).toBe(false);
    expect(shouldSendNotification({ ...base, permission: "denied" })).toBe(false);
    expect(shouldSendNotification({ ...base, permission: "unsupported" })).toBe(false);
  });
});
