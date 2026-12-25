import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import { GEMINI_MODELS, type GeminiModel } from "./gemini-models";

export const HIGH_THINKING_CONFIG: ThinkingConfig = {
  thinkingLevel: ThinkingLevel.HIGH,
};

export interface GeminiAttemptMetadata {
  attemptedModels: GeminiModel[];
  unavailableModels: GeminiModel[];
}

export type GeminiFallbackResult<T> =
  | (GeminiAttemptMetadata & {
      ok: true;
      value: T;
      usedModel: GeminiModel;
    })
  | (GeminiAttemptMetadata & {
      ok: false;
      status: 400 | 401 | 403 | 429 | 502;
      error: string;
    });

function geminiErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function geminiErrorStatus(error: unknown): number | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
  ) {
    return error.status;
  }
  const match = geminiErrorText(error).match(/\b(400|401|403|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

export function isGeminiQuotaError(error: unknown): boolean {
  return geminiErrorStatus(error) === 429 ||
    /quota|rate[-_ ]?limit|resource[_ ]?exhausted/i.test(geminiErrorText(error));
}

/**
 * A 429 also covers the per minute limit and a 503 is a passing overload. Only an
 * exhausted per day allowance justifies taking the model out until the reset;
 * anything else just moves this request on to the next model.
 */
export function isGeminiDailyQuotaError(error: unknown): boolean {
  return isGeminiQuotaError(error) && /PerDay|per[ _-]?day|daily/i.test(geminiErrorText(error));
}

export function isRetryableGeminiModelError(error: unknown): boolean {
  const status = geminiErrorStatus(error);
  return status === 404 ||
    [500, 502, 503, 504].includes(status ?? 0) ||
    /NOT_FOUND|model.*(not found|unsupported|unavailable)|service unavailable|internal server error/i.test(geminiErrorText(error));
}

export function mapGeminiUpstreamError(error: unknown): {
  status: 400 | 401 | 403 | 502;
  error: string;
} {
  const text = geminiErrorText(error);
  if (/API_KEY_INVALID|api[_ ]?key.*invalid|api key not valid/i.test(text)) {
    return { status: 401, error: "Invalid Gemini API Key." };
  }
  if (/PERMISSION_DENIED|forbidden|permission.*denied/i.test(text)) {
    return { status: 403, error: "API key permission denied." };
  }
  if (/INVALID_ARGUMENT|invalid argument|invalid image|unsupported image|malformed/i.test(text)) {
    return { status: 400, error: "Gemini rejected the request." };
  }
  return { status: 502, error: "Gemini request failed." };
}

export async function runGeminiWithFallback<T>(input: {
  apiKey: string;
  excludedModels?: readonly GeminiModel[];
  logLabel: string;
  generate: (client: GoogleGenAI, model: GeminiModel) => Promise<T>;
}): Promise<GeminiFallbackResult<T>> {
  const excludedModels = new Set(input.excludedModels ?? []);
  const availableModels = GEMINI_MODELS.filter((model) => !excludedModels.has(model));
  const attemptedModels: GeminiModel[] = [];
  const unavailableModels: GeminiModel[] = [];
  let sawQuotaError = false;

  if (availableModels.length === 0) {
    return {
      ok: false,
      status: 429,
      error: "Daily request allowance is used for every Gemini model.",
      attemptedModels,
      unavailableModels,
    };
  }

  for (const model of availableModels) {
    attemptedModels.push(model);
    try {
      const value = await input.generate(new GoogleGenAI({ apiKey: input.apiKey }), model);
      return { ok: true, value, usedModel: model, attemptedModels, unavailableModels };
    } catch (error) {
      const status = geminiErrorStatus(error);
      // Flattened into the message because structured second arguments are dropped by
      // the Next dev logger, which reduced every upstream failure to an empty object.
      console.error(
        `[${input.logLabel}] Gemini request failed | model=${model} | status=${status ?? "unknown"}` +
        ` | name=${error instanceof Error ? error.name : typeof error}` +
        ` | message=${geminiErrorText(error).slice(0, 800)}`,
      );
      if (isGeminiDailyQuotaError(error)) unavailableModels.push(model);
      if (isGeminiQuotaError(error)) {
        sawQuotaError = true;
        continue;
      }
      if (isRetryableGeminiModelError(error)) continue;
      const mapped = mapGeminiUpstreamError(error);
      return { ok: false, ...mapped, attemptedModels, unavailableModels };
    }
  }

  // A run of overloads or missing models is not a quota problem, and calling it one
  // tells the user to wait for a reset that will not help.
  return sawQuotaError
    ? {
        ok: false,
        status: 429,
        error: "All available Gemini models are currently rate limited.",
        attemptedModels,
        unavailableModels,
      }
    : {
        ok: false,
        status: 502,
        error: "Gemini is unavailable right now. Please try again shortly.",
        attemptedModels,
        unavailableModels,
      };
}
