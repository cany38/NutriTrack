import { recordGeminiModelAttempts } from "./storage";

export interface GeminiResponseAttemptMetadata {
  attemptedModels: string[];
  unavailableModels: string[];
}

type GeminiUsageRecorder = (
  profileId: string,
  attemptedModels: readonly string[],
  unavailableModels: readonly string[],
  day: string,
) => unknown;

export function buildGeminiRequest<T>(apiKey: string, body: T) {
  return {
    headers: {
      "Content-Type": "application/json",
      "x-gemini-api-key": apiKey,
    },
    body: JSON.stringify(body),
  };
}

export function extractGeminiAttemptMetadata(value: unknown): GeminiResponseAttemptMetadata {
  if (typeof value !== "object" || value === null) {
    return { attemptedModels: [], unavailableModels: [] };
  }
  const response = value as Record<string, unknown>;
  const attemptedModels = Array.isArray(response.attemptedModels)
    ? response.attemptedModels.filter((item): item is string => typeof item === "string")
    : [];
  const unavailableModels = Array.isArray(response.unavailableModels)
    ? response.unavailableModels.filter((item): item is string => typeof item === "string")
    : [];
  return { attemptedModels, unavailableModels };
}

export function recordGeminiResponseUsage(
  profileId: string,
  day: string,
  value: unknown,
  record: GeminiUsageRecorder = recordGeminiModelAttempts,
): void {
  const metadata = extractGeminiAttemptMetadata(value);
  if (metadata.attemptedModels.length === 0 && metadata.unavailableModels.length === 0) return;
  try {
    record(profileId, metadata.attemptedModels, metadata.unavailableModels, day);
  } catch {
    // Gemini requests can continue when local quota persistence is unavailable.
  }
}
