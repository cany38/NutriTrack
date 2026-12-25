import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent }; },
  ThinkingLevel: { HIGH: "HIGH" },
  Type: { OBJECT: "object", BOOLEAN: "boolean", STRING: "string", ARRAY: "array", NUMBER: "number" },
}));
import { mapUpstreamError, POST } from "./route";
import { GEMINI_MODELS } from "@/lib/gemini-models";

function request(body: unknown, key = "valid-api-key-that-is-long") {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...(key ? { "x-gemini-api-key": key } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/analyze", () => {
  beforeEach(() => generateContent.mockReset());

  it("requires the API key header and rejects invalid JSON", async () => {
    expect((await POST(request({ action: "verify" }, ""))).status).toBe(401);
    expect((await POST(request("{"))).status).toBe(400);
  });

  it.each([
    [{ action: "analyze", imageBase64: "QQ==", mimeType: "image/gif" }, 400],
    [{ action: "analyze", imageBase64: "not base64", mimeType: "image/png" }, 400],
    [{ action: "analyze", imageBase64: "", mimeType: "image/png" }, 400],
    [{ action: "analyze", imageBase64: "A".repeat(11_184_812), mimeType: "image/png" }, 400],
  ])("rejects invalid image input before constructing Gemini", async (body, status) => {
    expect((await POST(request(body))).status).toBe(status);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("sanitizes and bounds Gemini items", async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      name: `  ${"N".repeat(150)}${index}  `, quantity: ` ${"Q".repeat(150)} `, calories: 1,
      proteinG: 2, carbsG: 3, fatG: 4, confidence: "high",
    }));
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items }) });
    const response = await POST(request({ action: "analyze", imageBase64: "QQ==", mimeType: "image/png" }));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.items).toHaveLength(20);
    expect(data.items[0].name.length).toBeLessThanOrEqual(120);
    expect(data.items[0].quantity.length).toBeLessThanOrEqual(120);
  });

  it("rounds float noise from Gemini before returning items", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [{
      name: "Yumurta", quantity: "1 adet", calories: 151.0000000002, proteinG: 8.799999999999999, carbsG: 18.2, fatG: 5.199999999999999, confidence: "high",
    }] }) });
    const response = await POST(request({ action: "analyze", notes: "Yumurta" }));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.items[0].calories).toBe(151);
    expect(data.items[0].proteinG).toBe(8.8);
    expect(data.items[0].fatG).toBe(5.2);
  });

  it("sends optional user notes as analysis context", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [{
      name: "Chocolate", quantity: "180 g", calories: 950, proteinG: 10, carbsG: 100, fatG: 55, confidence: "high",
    }] }) });

    const response = await POST(request({ action: "analyze", imageBase64: "QQ==", mimeType: "image/png", notes: "This chocolate weighs 180 grams." }));
    expect(response.status).toBe(200);
    expect(generateContent.mock.calls[0][0].contents.parts[1].text).toContain("This chocolate weighs 180 grams.");
  });

  it("includes Turkish instruction when language is tr", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [{
      name: "Elma", quantity: "1 adet", calories: 52, proteinG: 0.3, carbsG: 14, fatG: 0.2, confidence: "high",
    }] }) });

    const response = await POST(request({ action: "analyze", notes: "Elma", language: "tr" }));
    expect(response.status).toBe(200);
    expect(generateContent.mock.calls[0][0].contents.parts[0].text).toContain("Write every human readable text field in Turkish.");
  });

  it("analyzes a food description without requiring an image", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [{
      name: "Mentos", quantity: "1 piece", calories: 10, proteinG: 0, carbsG: 2.5, fatG: 0, confidence: "medium",
    }] }) });

    const response = await POST(request({ action: "analyze", notes: "1 Mentos" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.items[0].name).toBe("Mentos");
    expect(generateContent.mock.calls[0][0].contents.parts).toHaveLength(1);
    expect(generateContent.mock.calls[0][0].contents.parts[0].text).toContain("1 Mentos");
    expect(generateContent.mock.calls[0][0].config.thinkingConfig).toEqual({ thinkingLevel: "HIGH" });
  });

  it("rejects an empty analysis request", async () => {
    const response = await POST(request({ action: "analyze", notes: "   " }));
    expect(response.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("falls back when a Gemini model is unavailable", async () => {
    generateContent
      .mockRejectedValueOnce(new Error("NOT_FOUND: model is not found"))
      .mockResolvedValueOnce({ text: JSON.stringify({ isFood: true, items: [{
        name: "Soup", quantity: "1 bowl", calories: 180, proteinG: 8, carbsG: 22, fatG: 6, confidence: "medium",
      }] }) });

    const response = await POST(request({ action: "analyze", imageBase64: "QQ==", mimeType: "image/png" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.usedModel).toBe(GEMINI_MODELS[1]);
    expect(data.attemptedModels).toEqual(GEMINI_MODELS.slice(0, 2));
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  const soup = { text: JSON.stringify({ isFood: true, items: [{
    name: "Soup", quantity: "1 bowl", calories: 180, proteinG: 8, carbsG: 22, fatG: 6, confidence: "medium",
  }] }) };

  it.each([
    ["a 503 overload", Object.assign(new Error("service unavailable"), { status: 503 })],
    ["a per minute 429", Object.assign(new Error("Quota exceeded for metric generate_content_free_tier_requests, quotaId: GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), { status: 429 })],
  ])("falls back without closing the model for the day after %s", async (_label, error) => {
    generateContent.mockRejectedValueOnce(error).mockResolvedValueOnce(soup);

    const response = await POST(request({ action: "analyze", notes: "Soup" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.unavailableModels).toEqual([]);
    expect(data.attemptedModels).toEqual(GEMINI_MODELS.slice(0, 2));
  });

  it("marks a model unavailable for the day once its daily allowance is spent", async () => {
    generateContent
      .mockRejectedValueOnce(Object.assign(new Error("Quota exceeded, quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier"), { status: 429 }))
      .mockResolvedValueOnce(soup);

    const response = await POST(request({ action: "analyze", notes: "Soup" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.unavailableModels).toEqual([GEMINI_MODELS[0]]);
  });

  it("returns 422 instead of a generic upstream failure when Gemini sends broken JSON", async () => {
    generateContent.mockResolvedValueOnce({ text: "{\"isFood\": true, \"items\": [" });

    const response = await POST(request({ action: "analyze", notes: "Soup" }));
    const data = await response.json();

    expect(response.status).toBe(422);
    expect(data.unavailableModels).toEqual([]);
  });

  it("verifies a key on a later model when the first one is not available", async () => {
    generateContent
      .mockRejectedValueOnce(new Error("NOT_FOUND: model is not found"))
      .mockResolvedValueOnce({ text: "ok" });

    const response = await POST(request({ action: "verify" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.valid).toBe(true);
  });

  it("still rejects an invalid key during verification", async () => {
    generateContent.mockRejectedValueOnce(new Error("API_KEY_INVALID"));

    const response = await POST(request({ action: "verify" }));
    expect(response.status).toBe(401);
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("skips models whose local daily allowance is exhausted", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [{
      name: "Soup", quantity: "1 bowl", calories: 180, proteinG: 8, carbsG: 22, fatG: 6, confidence: "medium",
    }] }) });

    const response = await POST(request({ action: "analyze", notes: "Soup", excludedModels: GEMINI_MODELS.slice(0, 2) }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(generateContent.mock.calls[0][0].model).toBe(GEMINI_MODELS[2]);
    expect(data.attemptedModels).toEqual([GEMINI_MODELS[2]]);
  });

  it("does not report a rate limit when every model failed for another reason", async () => {
    GEMINI_MODELS.forEach(() => generateContent.mockRejectedValueOnce(Object.assign(new Error("service unavailable"), { status: 503 })));

    const response = await POST(request({ action: "analyze", notes: "Soup" }));
    const data = await response.json();

    expect(response.status).toBe(502);
    expect(data.error).not.toMatch(/rate limit/i);
    expect(data.attemptedModels).toEqual([...GEMINI_MODELS]);
    expect(data.unavailableModels).toEqual([]);
  });

  it("still reports a rate limit when the models ran out of quota", async () => {
    GEMINI_MODELS.forEach(() => generateContent.mockRejectedValueOnce(Object.assign(new Error("Quota exceeded, quotaId: GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), { status: 429 })));

    const response = await POST(request({ action: "analyze", notes: "Soup" }));

    expect(response.status).toBe(429);
  });

  it("stops before Gemini when all model allowances are exhausted", async () => {
    const response = await POST(request({ action: "analyze", notes: "Soup", excludedModels: GEMINI_MODELS }));
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.attemptedModels).toEqual([]);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it.each([
    ["API_KEY_INVALID raw secret", 401],
    ["PERMISSION_DENIED raw secret", 403],
    ["INVALID_ARGUMENT malformed image", 400],
    ["unexpected raw SDK detail", 502],
  ])("maps upstream errors without exposing SDK messages", (message, status) => {
    expect(mapUpstreamError(new Error(message))).toMatchObject({ status });
    expect(JSON.stringify(mapUpstreamError(new Error(message)))).not.toContain(message);
  });

  it("maps quota errors to a retryable response", () => {
    expect(mapUpstreamError(new Error("429 quota"))).toMatchObject({ status: 502 });
  });
});

describe("caffeine estimation", () => {
  beforeEach(() => generateContent.mockReset());

  it("asks Gemini for caffeineMg and returns the estimate per item", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [
      { name: "Latte", quantity: "1 cup", calories: 190, proteinG: 10, carbsG: 18, fatG: 8, caffeineMg: 75, confidence: "high" },
      { name: "Croissant", quantity: "1 piece", calories: 270, proteinG: 5, carbsG: 30, fatG: 14, caffeineMg: 0, confidence: "high" },
    ] }) });

    const response = await POST(request({ action: "analyze", notes: "latte and a croissant" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.items[0].caffeineMg).toBe(75);
    // 0 mg is dropped rather than stored, so a caffeine free item stays clean
    expect(data.items[1].caffeineMg).toBeUndefined();
    expect(generateContent.mock.calls[0][0].contents.parts[0].text).toContain("caffeineMg");
    expect(generateContent.mock.calls[0][0].config.responseSchema.required).toContain("isFood");
    expect(generateContent.mock.calls[0][0].config.responseSchema.properties.items.items.required).toContain("caffeineMg");
  });

  it("drops implausible caffeine values instead of failing the whole analysis", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ isFood: true, items: [
      { name: "Coffee", quantity: "1 cup", calories: 5, proteinG: 0, carbsG: 1, fatG: 0, caffeineMg: -30, confidence: "high" },
      { name: "Energy drink", quantity: "1 can", calories: 110, proteinG: 0, carbsG: 27, fatG: 0, caffeineMg: 99999, confidence: "low" },
      { name: "Tea", quantity: "1 cup", calories: 2, proteinG: 0, carbsG: 0, fatG: 0, caffeineMg: "lots", confidence: "low" },
    ] }) });

    const response = await POST(request({ action: "analyze", notes: "drinks" }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.items).toHaveLength(3);
    expect(data.items[0].caffeineMg).toBeUndefined();
    expect(data.items[1].caffeineMg).toBe(1000);
    expect(data.items[2].caffeineMg).toBeUndefined();
  });
});
