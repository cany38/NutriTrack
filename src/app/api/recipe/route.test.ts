import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent }; },
  ThinkingLevel: { HIGH: "HIGH" },
  Type: { OBJECT: "object", STRING: "string", ARRAY: "array", INTEGER: "integer", NUMBER: "number" },
}));

import { GEMINI_MODELS } from "@/lib/gemini-models";
import { POST } from "./route";

const body = {
  action: "generate",
  day: "2026-08-24",
  remainingCalories: 820,
  calorieBudget: 410,
  description: "A warm chicken and rice meal without dairy",
};

function recipe(overrides: Record<string, unknown> = {}) {
  return {
    title: "Lemon chicken rice bowl",
    summary: "A warm bowl with vegetables and a bright lemon finish.",
    totalCalories: 398,
    proteinG: 34.5,
    carbsG: 42,
    fatG: 9.5,
    prepMinutes: 10,
    cookMinutes: 20,
    ingredients: [
      { name: "Chicken breast", amount: "120 g" },
      { name: "Cooked rice", amount: "120 g" },
    ],
    steps: ["Season and cook the chicken.", "Add the rice and serve warm."],
    portionNote: "Makes one complete bowl.",
    tips: ["Add lemon after cooking."],
    ...overrides,
  };
}

function request(value: unknown, key = "valid-api-key-that-is-long") {
  return new Request("http://localhost/api/recipe", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...(key ? { "x-gemini-api-key": key } : {}) },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });
}

describe("POST /api/recipe", () => {
  beforeEach(() => generateContent.mockReset());

  it("rejects missing keys and invalid JSON before Gemini", async () => {
    expect((await POST(request(body, ""))).status).toBe(401);
    expect((await POST(request("{"))).status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("blocks generation when no calories remain or the budget exceeds the remainder", async () => {
    const noCalories = await POST(request({ ...body, remainingCalories: 0, calorieBudget: 0 }));
    expect(noCalories.status).toBe(400);
    expect(await noCalories.json()).toMatchObject({ error: "No calories remain for this day." });
    expect((await POST(request({ ...body, calorieBudget: 821 }))).status).toBe(400);
    expect((await POST(request({ ...body, description: " " }))).status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("returns a structured recipe within the selected budget", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify(recipe()) });
    const response = await POST(request(body));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.title).toBe("Lemon chicken rice bowl");
    expect(data.totalCalories).toBeLessThanOrEqual(body.calorieBudget);
    expect(data.usedModel).toBe(GEMINI_MODELS[0]);
    expect(generateContent.mock.calls[0][0].contents).toContain(body.description);
    expect(generateContent.mock.calls[0][0].contents).toContain("no more than 410 kcal");
    expect(generateContent.mock.calls[0][0].config.responseMimeType).toBe("application/json");
    expect(generateContent.mock.calls[0][0].config.thinkingConfig).toEqual({ thinkingLevel: "HIGH" });
  });

  it("includes Turkish instruction when language is tr", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify(recipe()) });
    const response = await POST(request({ ...body, language: "tr" }));
    expect(response.status).toBe(200);
    expect(generateContent.mock.calls[0][0].contents).toContain("Write every human readable text field in Turkish.");
  });

  it("rejects malformed output and recipes above the selected budget", async () => {
    generateContent.mockResolvedValueOnce({ text: "not json" });
    expect((await POST(request(body))).status).toBe(422);

    generateContent.mockResolvedValueOnce({ text: JSON.stringify(recipe({ totalCalories: 411 })) });
    expect((await POST(request(body))).status).toBe(422);
  });

  it("falls back, skips excluded models, and stops when allowance is exhausted", async () => {
    generateContent
      .mockRejectedValueOnce(new Error("NOT_FOUND: model is not found"))
      .mockResolvedValueOnce({ text: JSON.stringify(recipe()) });
    const fallback = await POST(request(body));
    expect((await fallback.json()).usedModel).toBe(GEMINI_MODELS[1]);

    generateContent.mockReset();
    generateContent.mockResolvedValue({ text: JSON.stringify(recipe()) });
    const skipped = await POST(request({ ...body, excludedModels: GEMINI_MODELS.slice(0, 2) }));
    expect((await skipped.json()).usedModel).toBe(GEMINI_MODELS[2]);

    generateContent.mockReset();
    const exhausted = await POST(request({ ...body, excludedModels: GEMINI_MODELS }));
    expect(exhausted.status).toBe(429);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("does not expose raw Gemini errors", async () => {
    generateContent.mockImplementationOnce(() => { throw new Error("API_KEY_INVALID secret detail"); });
    const response = await POST(request(body));
    const data = await response.json();
    expect(response.status).toBe(401);
    expect(JSON.stringify(data)).not.toContain("secret detail");
  });
});
