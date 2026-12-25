import { Type } from "@google/genai";
import { sanitizeAnalysisResponse, validateAnalyzeRequest } from "@/lib/api-validation";
import { HIGH_THINKING_CONFIG, mapGeminiUpstreamError, runGeminiWithFallback } from "@/lib/gemini-server";
import { localApiRejection } from "@/lib/host-access";
export const runtime = "nodejs";
const itemSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    quantity: { type: Type.STRING },
    calories: { type: Type.NUMBER },
    proteinG: { type: Type.NUMBER },
    carbsG: { type: Type.NUMBER },
    fatG: { type: Type.NUMBER },
    caffeineMg: { type: Type.NUMBER },
    confidence: { type: Type.STRING, enum: ["high", "medium", "low"] },
  },
  required: ["name", "quantity", "calories", "proteinG", "carbsG", "fatG", "caffeineMg", "confidence"],
} as const;
const responseSchema = {
  type: Type.OBJECT,
  properties: {
    isFood: { type: Type.BOOLEAN },
    items: { type: Type.ARRAY, items: itemSchema },
    nonFoodReason: { type: Type.STRING },
  },
  required: ["isFood", "items"],
} as const;
const caffeineRule = "For every item also estimate caffeineMg, the caffeine in milligrams for the stated quantity. Use 0 for anything that carries no caffeine. Coffee, tea, energy drinks, cola, matcha, chocolate and pre workout drinks do carry caffeine.";
const IMAGE_PROMPT = `Identify consumable food and drink in this image and estimate each item's nutrition. ${caffeineRule} Return JSON.`;
const TEXT_PROMPT = `Estimate the nutrition for the food or drink described by the user. Respect the stated quantity. ${caffeineRule} Return JSON.`;
function analysisPrompt(notes?: string, hasImage = true, language?: "en" | "tr") {
  const langRule = language === "tr" ? "\n\nWrite every human readable text field in Turkish." : "";
  if (!hasImage) return `${TEXT_PROMPT}\n\nFood description:\n${notes}${langRule}`;
  return (notes ? `${IMAGE_PROMPT}\n\nUser provided context. Use it as an estimate aid, especially for stated weights or portions, but still analyze the image:\n${notes}` : IMAGE_PROMPT) + langRule;
}
export const mapUpstreamError = mapGeminiUpstreamError;
export async function POST(request: Request): Promise<Response> {
  const rejection = localApiRejection(request);
  if (rejection) return rejection;
  let body: unknown; try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON data." }, { status: 400 }); }
  const parsed = validateAnalyzeRequest(body, request.headers.get("x-gemini-api-key"));
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: parsed.status });
  const key = request.headers.get("x-gemini-api-key")!.trim();
  if (parsed.action === "verify") {
    if (key.length < 15) return Response.json({ valid: false, error: "Invalid key format." }, { status: 400 });
    // Walk the same cascade as analysis, so a key is not rejected just because the
    // newest model is not offered to it yet.
    const check = await runGeminiWithFallback({
      apiKey: key,
      logLabel: "verify",
      generate: (client, model) => client.models.generateContent({ model, contents: "ping", config: { maxOutputTokens: 2 } }),
    });
    if (check.ok) return Response.json({ valid: true, message: "API key verified successfully!" });
    if (check.status === 429) return Response.json({ valid: true, warning: "API key is valid but rate limit quota has been reached." });
    return Response.json({ valid: false, error: check.status === 502 ? "Verification failed." : check.error }, { status: check.status });
  }
  const result = await runGeminiWithFallback({
    apiKey: key,
    excludedModels: parsed.excludedModels,
    logLabel: "analyze",
    generate: async (client, model) => {
      const hasImage = Boolean(parsed.imageBase64 && parsed.mimeType);
      const parts = hasImage
        ? [{ inlineData: { data: parsed.imageBase64!, mimeType: parsed.mimeType! } }, { text: analysisPrompt(parsed.notes, true, parsed.language) }]
        : [{ text: analysisPrompt(parsed.notes, false, parsed.language) }];
      const response = await client.models.generateContent({
        model,
        contents: { parts },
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
    const metadata = { attemptedModels: result.attemptedModels, unavailableModels: result.unavailableModels };
    const payload = result.status === 429
      ? { error: result.error, ...metadata }
      : { status: result.status, error: result.error, ...metadata };
    return Response.json(payload, { status: result.status });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(result.value);
  } catch {
    return Response.json({ isFood: false, items: [], error: "Gemini returned an incomplete estimate. Try again.", attemptedModels: result.attemptedModels, unavailableModels: result.unavailableModels }, { status: 422 });
  }
  const sanitized = sanitizeAnalysisResponse(raw);
  if (!sanitized || sanitized.items.length === 0) {
    return Response.json({ isFood: false, items: [], error: "No food could be estimated from this input.", attemptedModels: result.attemptedModels, unavailableModels: result.unavailableModels }, { status: 422 });
  }
  return Response.json({
    ...sanitized,
    usedModel: result.usedModel,
    attemptedModels: result.attemptedModels,
    unavailableModels: result.unavailableModels,
  });
}
