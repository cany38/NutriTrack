import { Type } from "@google/genai";
import { localApiRejection } from "@/lib/host-access";
import { HIGH_THINKING_CONFIG, runGeminiWithFallback } from "@/lib/gemini-server";
import {
  buildRecipePrompt,
  sanitizeRecipeRecommendation,
  validateRecipeRecommendationRequest,
} from "@/lib/recipe";

export const runtime = "nodejs";

const stringItems = { type: Type.STRING } as const;
const responseSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    summary: { type: Type.STRING },
    totalCalories: { type: Type.INTEGER },
    proteinG: { type: Type.NUMBER },
    carbsG: { type: Type.NUMBER },
    fatG: { type: Type.NUMBER },
    prepMinutes: { type: Type.INTEGER },
    cookMinutes: { type: Type.INTEGER },
    ingredients: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          amount: { type: Type.STRING },
        },
        required: ["name", "amount"],
      },
    },
    steps: { type: Type.ARRAY, items: stringItems },
    portionNote: { type: Type.STRING },
    tips: { type: Type.ARRAY, items: stringItems },
  },
  required: [
    "title",
    "summary",
    "totalCalories",
    "proteinG",
    "carbsG",
    "fatG",
    "prepMinutes",
    "cookMinutes",
    "ingredients",
    "steps",
    "portionNote",
    "tips",
  ],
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
  const parsed = validateRecipeRecommendationRequest(body, apiKey);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: parsed.status });

  const result = await runGeminiWithFallback({
    apiKey: apiKey!.trim(),
    excludedModels: parsed.excludedModels,
    logLabel: "recipe",
    generate: async (client, model) => {
      const response = await client.models.generateContent({
        model,
        contents: buildRecipePrompt(parsed),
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
    const error = result.status === 502 ? "Gemini could not create this recipe." : result.error;
    return Response.json({ error, attemptedModels: result.attemptedModels, unavailableModels: result.unavailableModels }, { status: result.status });
  }

  let rawRecommendation: unknown;
  try {
    rawRecommendation = JSON.parse(result.value);
  } catch {
    return Response.json({
      error: "Gemini returned an incomplete recipe. Try generating it again.",
      attemptedModels: result.attemptedModels,
      unavailableModels: result.unavailableModels,
    }, { status: 422 });
  }

  const recommendation = sanitizeRecipeRecommendation(rawRecommendation, parsed.calorieBudget);
  if (!recommendation) {
    return Response.json({
      error: "Gemini returned a recipe outside the selected calorie limit. Try generating it again.",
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
