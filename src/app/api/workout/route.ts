import { Type } from "@google/genai";
import { localApiRejection } from "@/lib/host-access";
import { HIGH_THINKING_CONFIG, runGeminiWithFallback } from "@/lib/gemini-server";
import {
  WORKOUT_EQUIPMENT,
  WORKOUT_INTENSITIES,
  WORKOUT_PHASES,
  buildWorkoutPrompt,
  sanitizeWorkoutRecommendation,
  validateWorkoutRecommendationRequest,
} from "@/lib/workout";

export const runtime = "nodejs";

const equipmentItems = { type: Type.STRING, enum: [...WORKOUT_EQUIPMENT] } as const;
const stringItems = { type: Type.STRING } as const;
const alternativeSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    equipment: { type: Type.ARRAY, items: equipmentItems },
    reason: { type: Type.STRING },
  },
  required: ["name", "equipment", "reason"],
} as const;
const exerciseSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    sets: { type: Type.INTEGER },
    prescription: { type: Type.STRING },
    effort: { type: Type.STRING },
    restSeconds: { type: Type.INTEGER },
    tempo: { type: Type.STRING },
    targetAreas: { type: Type.ARRAY, items: stringItems },
    equipment: { type: Type.ARRAY, items: equipmentItems },
    cues: { type: Type.ARRAY, items: stringItems },
    alternatives: { type: Type.ARRAY, items: alternativeSchema },
  },
  required: ["name", "sets", "prescription", "effort", "restSeconds", "tempo", "targetAreas", "equipment", "cues", "alternatives"],
} as const;
const responseSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    summary: { type: Type.STRING },
    sessionGoal: { type: Type.STRING },
    totalMinutes: { type: Type.INTEGER },
    intensity: { type: Type.STRING, enum: [...WORKOUT_INTENSITIES] },
    focusAreas: { type: Type.ARRAY, items: stringItems },
    equipment: { type: Type.ARRAY, items: equipmentItems },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          phase: { type: Type.STRING, enum: [...WORKOUT_PHASES] },
          title: { type: Type.STRING },
          purpose: { type: Type.STRING },
          estimatedMinutes: { type: Type.INTEGER },
          exercises: { type: Type.ARRAY, items: exerciseSchema },
        },
        required: ["phase", "title", "purpose", "estimatedMinutes", "exercises"],
      },
    },
    safetyNotes: { type: Type.ARRAY, items: stringItems },
    progressionTip: { type: Type.STRING },
  },
  required: ["title", "summary", "sessionGoal", "totalMinutes", "intensity", "focusAreas", "equipment", "sections", "safetyNotes", "progressionTip"],
} as const;

export async function POST(request: Request): Promise<Response> {
  const rejection = localApiRejection(request);
  if (rejection) return rejection;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON data." }, { status: 400 });
  }

  const apiKey = request.headers.get("x-gemini-api-key");
  const parsed = validateWorkoutRecommendationRequest(body, apiKey);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: parsed.status });

  const result = await runGeminiWithFallback({
    apiKey: apiKey!.trim(),
    excludedModels: parsed.excludedModels,
    logLabel: "workout",
    generate: async (client, model) => {
      const response = await client.models.generateContent({
        model,
        contents: buildWorkoutPrompt(parsed),
        config: {
          responseMimeType: "application/json",
          responseSchema,
          thinkingConfig: HIGH_THINKING_CONFIG,
        },
      });
      return response.text ?? "";
    },
  });

  if (!result.ok) {
    const error = result.status === 502 ? "Gemini could not create this workout." : result.error;
    return Response.json({ error, attemptedModels: result.attemptedModels, unavailableModels: result.unavailableModels }, { status: result.status });
  }

  let rawRecommendation: unknown;
  try {
    rawRecommendation = JSON.parse(result.value);
  } catch {
    return Response.json({
      error: "Gemini returned an incomplete workout. Try generating it again.",
      attemptedModels: result.attemptedModels,
      unavailableModels: result.unavailableModels,
    }, { status: 422 });
  }
  const recommendation = sanitizeWorkoutRecommendation(rawRecommendation, parsed.preferences.equipment);
  if (!recommendation) {
    return Response.json({
      error: "Gemini returned an incomplete workout. Try generating it again.",
      attemptedModels: result.attemptedModels,
      unavailableModels: result.unavailableModels,
    }, { status: 422 });
  }

  return Response.json({
    ...recommendation,
    usedModel: result.usedModel,
    attemptedModels: result.attemptedModels,
    unavailableModels: result.unavailableModels,
  });
}
