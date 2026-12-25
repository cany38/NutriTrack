import { isGeminiModel, type GeminiModel } from "./gemini-models";

export interface AnalyzeRequest { action: "verify" | "analyze"; imageBase64?: string; mimeType?: string; notes?: string; excludedModels?: GeminiModel[]; language?: "en" | "tr"; }
export interface ApiValidationError { error: string; status: 400 | 401; }
export interface SanitizedAnalysis { isFood?: boolean; items: Array<{ name: string; quantity: string; calories: number; proteinG: number; carbsG: number; fatG: number; caffeineMg?: number; confidence: "high" | "medium" | "low" }>; nonFoodReason?: string; }
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const confidence = new Set(["high", "medium", "low"]);
function validBase64(value: string): boolean {
  if (value.length === 0 || value.length > 11_184_811) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const content = padding ? value.slice(0, -padding) : value;
  if (content.length % 4 === 1 || (padding && value.length % 4 !== 0)) return false;
  return [...content].every(char => /[A-Za-z0-9+/]/.test(char));
}
export function decodeImageBase64(value: unknown, mimeType: unknown): { data: string; bytes: number } | ApiValidationError {
  if (typeof value !== "string" || typeof mimeType !== "string" || !MIME.has(mimeType) || !validBase64(value)) return { error: "Invalid image data or file type.", status: 400 };
  const bytes = Math.floor(value.length * 3 / 4) - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
  if (bytes <= 0 || bytes > 8 * 1024 * 1024) return { error: bytes > 0 ? "Image size exceeds the 8 MiB limit." : "Image data is empty.", status: 400 };
  return { data: value, bytes };
}
export function validateAnalyzeRequest(body: unknown, apiKey: string | null): AnalyzeRequest | ApiValidationError {
  if (!apiKey?.trim()) return { error: "Gemini API key is required.", status: 401 };
  if (typeof body !== "object" || body === null) return { error: "Invalid request data.", status: 400 };
  const b = body as Record<string, unknown>;
  if (b.action === "verify") return { action: "verify" };
  const notes = typeof b.notes === "string" ? b.notes.trim().slice(0, 500) : undefined;
  const language = b.language === "en" || b.language === "tr" ? b.language : undefined;
  const excludedModels = Array.isArray(b.excludedModels) ? [...new Set(b.excludedModels.filter(isGeminiModel))] : undefined;
  const hasImageInput = b.imageBase64 !== undefined || b.mimeType !== undefined;
  if (!hasImageInput) {
    return notes ? { action: "analyze", notes, excludedModels, language } : { error: "Add a food description or image.", status: 400 };
  }
  const image = decodeImageBase64(b.imageBase64, b.mimeType);
  return "error" in image ? image : { action: "analyze", imageBase64: image.data, mimeType: b.mimeType as string, notes, excludedModels, language };
}
export const MAX_ITEM_CAFFEINE_MG = 1000;
// Gemini estimates caffeine per item; anything missing, negative or implausible is dropped
// rather than defaulted, so a bad estimate never silently inflates the daily caffeine total.
export function sanitizeCaffeineMg(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(Math.round(value), MAX_ITEM_CAFFEINE_MG);
}
function roundMacro(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function sanitizeAnalysisResponse(value: unknown): SanitizedAnalysis | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.isFood !== "boolean" || !Array.isArray(raw.items)) return null;
  const items = raw.items.slice(0, 20).flatMap(item => {
    if (typeof item !== "object" || item === null) return [];
    const r = item as Record<string, unknown>;
    if (typeof r.name !== "string" || typeof r.quantity !== "string" || !confidence.has(r.confidence as string)) return [];
    const numbers = [r.calories, r.proteinG, r.carbsG, r.fatG];
    if (!numbers.every(n => typeof n === "number" && Number.isFinite(n) && n >= 0)) return [];
    return [{ name: r.name.trim().slice(0, 120), quantity: r.quantity.trim().slice(0, 120), calories: Math.round(r.calories as number), proteinG: roundMacro(r.proteinG as number), carbsG: roundMacro(r.carbsG as number), fatG: roundMacro(r.fatG as number), caffeineMg: sanitizeCaffeineMg(r.caffeineMg), confidence: r.confidence as "high" | "medium" | "low" }];
  });
  return { isFood: raw.isFood, items, nonFoodReason: typeof raw.nonFoodReason === "string" ? raw.nonFoodReason.slice(0, 160) : undefined };
}
