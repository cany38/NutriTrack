import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent }; },
  ThinkingLevel: { HIGH: "HIGH" },
  Type: { OBJECT: "object", STRING: "string", ARRAY: "array", INTEGER: "integer" },
}));

import { GEMINI_MODELS } from "@/lib/gemini-models";
import { POST } from "./route";

const body = {
  action: "recommend",
  day: "2026-08-24",
  profile: {
    ageYears: 31,
    sex: "male",
    weightKg: 82,
    heightCm: 178,
    bodyFatPercent: 19,
    goal: "lose",
    activityLevel: "moderate",
    routine: { scheduledForDay: true, usualMinutes: 60, usualIntensity: "moderate" },
  },
  preferences: {
    trainingType: "strength",
    location: "home",
    equipment: ["bodyweight", "dumbbells", "resistanceBands"],
    experience: "intermediate",
    focusAreas: ["fullBody", "core"],
    durationMinutes: 45,
    intensity: "moderate",
    readiness: "normal",
    limitations: "Protect the right knee during deep flexion.",
  },
};

function workout(overrides: Record<string, unknown> = {}) {
  return {
    title: "Full body strength",
    summary: "A controlled full body session for today.",
    sessionGoal: "Train major patterns with stable technique.",
    totalMinutes: 45,
    intensity: "moderate",
    focusAreas: ["Full body", "Core"],
    equipment: ["bodyweight", "dumbbells"],
    sections: [{
      phase: "main",
      title: "Strength block",
      purpose: "Practice the main movement patterns.",
      estimatedMinutes: 30,
      exercises: [{
        name: "Goblet squat",
        sets: 3,
        prescription: "8 repetitions",
        effort: "Keep 2 repetitions in reserve",
        restSeconds: 75,
        tempo: "Controlled",
        targetAreas: ["Quads", "Glutes"],
        equipment: ["dumbbells"],
        cues: ["Keep the whole foot grounded"],
        alternatives: [{ name: "Bodyweight squat", equipment: ["bodyweight"], reason: "Reduce external load" }],
      }],
    }],
    safetyNotes: ["Stop if pain becomes sharp or increases."],
    progressionTip: "Add one repetition before adding load.",
    ...overrides,
  };
}

function request(value: unknown, key = "valid-api-key-that-is-long") {
  return new Request("http://localhost/api/workout", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...(key ? { "x-gemini-api-key": key } : {}) },
    body: typeof value === "string" ? value : JSON.stringify(value),
  });
}

describe("POST /api/workout", () => {
  beforeEach(() => generateContent.mockReset());

  it("rejects missing keys, invalid JSON, and invalid preferences before Gemini", async () => {
    expect((await POST(request(body, ""))).status).toBe(401);
    expect((await POST(request("{"))).status).toBe(400);
    expect((await POST(request({ ...body, preferences: { ...body.preferences, durationMinutes: 5 } }))).status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("returns a structured personalized workout and fallback metadata", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify(workout()) });
    const response = await POST(request(body));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.title).toBe("Full body strength");
    expect(data.usedModel).toBe(GEMINI_MODELS[0]);
    expect(data.attemptedModels).toEqual([GEMINI_MODELS[0]]);
    expect(generateContent.mock.calls[0][0].contents).toContain("Protect the right knee");
    expect(generateContent.mock.calls[0][0].config.responseMimeType).toBe("application/json");
    expect(generateContent.mock.calls[0][0].config.thinkingConfig).toEqual({ thinkingLevel: "HIGH" });
  });

  it("includes Turkish instruction when language is tr", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify(workout()) });
    const response = await POST(request({ ...body, language: "tr" }));
    expect(response.status).toBe(200);
    expect(generateContent.mock.calls[0][0].contents).toContain("Write every human readable text field in Turkish.");
  });

  it("falls back to the next model when one is unavailable", async () => {
    generateContent
      .mockRejectedValueOnce(new Error("NOT_FOUND: model is not found"))
      .mockResolvedValueOnce({ text: JSON.stringify(workout()) });
    const response = await POST(request(body));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.usedModel).toBe(GEMINI_MODELS[1]);
    expect(data.attemptedModels).toEqual(GEMINI_MODELS.slice(0, 2));
  });

  it("skips excluded models and stops when every allowance is used", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify(workout()) });
    const first = await POST(request({ ...body, excludedModels: GEMINI_MODELS.slice(0, 2) }));
    expect((await first.json()).usedModel).toBe(GEMINI_MODELS[2]);

    generateContent.mockReset();
    const exhausted = await POST(request({ ...body, excludedModels: GEMINI_MODELS }));
    expect(exhausted.status).toBe(429);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("rejects malformed output and equipment outside the selected list", async () => {
    generateContent.mockResolvedValueOnce({ text: "not json" });
    expect((await POST(request(body))).status).toBe(422);

    generateContent.mockResolvedValueOnce({ text: JSON.stringify(workout({ equipment: ["barbell"] })) });
    expect((await POST(request(body))).status).toBe(422);
  });

  it("does not expose raw Gemini errors", async () => {
    generateContent.mockImplementationOnce(() => { throw new Error("API_KEY_INVALID secret detail"); });
    const response = await POST(request(body));
    const data = await response.json();
    expect(response.status).toBe(401);
    expect(JSON.stringify(data)).not.toContain("secret detail");
  });
});
