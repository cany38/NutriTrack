export const GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
] as const;

export type GeminiModel = typeof GEMINI_MODELS[number];

export const DAILY_MODEL_SCAN_LIMIT = 20;
export const GEMINI_QUOTA_TIME_ZONE = "America/Los_Angeles";

export const GEMINI_MODEL_SHORT_LABELS: Record<GeminiModel, string> = {
  "gemini-4-hydrogen": "4.0",
  "gemini-3.8-flash": "3.8",
  "gemini-3.7-flash": "3.7",
  "gemini-3.6-flash": "3.6",
  "gemini-3.5-flash": "3.5",
};

export function isGeminiModel(value: unknown): value is GeminiModel {
  return typeof value === "string" && GEMINI_MODELS.includes(value as GeminiModel);
}

export function geminiQuotaDayISO(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: GEMINI_QUOTA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function nextGeminiQuotaReset(date = new Date()): Date {
  const currentDay = geminiQuotaDayISO(date);
  let low = date.getTime();
  let high = low + 27 * 60 * 60 * 1000;
  while (geminiQuotaDayISO(new Date(high)) === currentDay) high += 60 * 60 * 1000;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (geminiQuotaDayISO(new Date(middle)) === currentDay) low = middle;
    else high = middle;
  }
  return new Date(high);
}
