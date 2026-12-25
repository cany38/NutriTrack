import { describe, expect, it, vi } from "vitest";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { forgetGeminiKey } from "./FoodUpload";

describe("BYOK request helpers", () => {
  it("puts the API key only in the request header", () => {
    const request = buildGeminiRequest("secret", { action: "analyze", imageBase64: "QQ==", mimeType: "image/png", notes: "This chocolate weighs 180 grams." });
    expect(request.headers["x-gemini-api-key"]).toBe("secret");
    expect(JSON.parse(request.body)).toEqual({ action: "analyze", imageBase64: "QQ==", mimeType: "image/png", notes: "This chocolate weighs 180 grams." });
    expect(request.body).not.toContain("secret");
  });

  it("builds a text only food analysis request", () => {
    const request = buildGeminiRequest("secret", { action: "analyze", notes: "1 Mentos" });
    expect(JSON.parse(request.body)).toEqual({ action: "analyze", notes: "1 Mentos" });
  });

  it("sends exhausted models so the server can skip them", () => {
    const request = buildGeminiRequest("secret", { action: "analyze", notes: "Soup", excludedModels: ["gemini-3.7-flash", "gemini-3.6-flash"] });
    expect(JSON.parse(request.body)).toMatchObject({ excludedModels: ["gemini-3.7-flash", "gemini-3.6-flash"] });
  });

  it("forgets the key through the storage removal path", () => {
    const remove = vi.fn();
    forgetGeminiKey("p1", remove);
    expect(remove).toHaveBeenCalledWith("p1", null);
  });

  it("records shared model attempt metadata for the active profile day", () => {
    const record = vi.fn();
    recordGeminiResponseUsage("p1", "2026-08-24", {
      attemptedModels: ["gemini-3.7-flash", 42],
      unavailableModels: ["gemini-3.7-flash", null],
    }, record);
    expect(record).toHaveBeenCalledWith(
      "p1",
      ["gemini-3.7-flash"],
      ["gemini-3.7-flash"],
      "2026-08-24",
    );
  });
});
