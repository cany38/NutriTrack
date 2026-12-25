"use client";

import { useEffect, useRef, useState } from "react";
import type { GeminiAnalysisResponse, MacroResult } from "@/lib/storage";
import { setGeminiApiKey, useGeminiApiKey, useGeminiDailyScanUsage, useGeminiQuotaDay } from "@/lib/storage";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
export function forgetGeminiKey(profileId: string, remove = setGeminiApiKey) { remove(profileId, null); }
import {
  ArrowRightIcon,
  Button,
  CameraIcon,
  CheckIcon,
  ClipboardIcon,
  LockIcon,
  MicrophoneIcon,
  SparklesIcon,
} from "./ui";
import { PrivacyNotice } from "./PrivacyNotice";

function mealNotificationDetail(items: MacroResult[]): string {
  const calories = Math.round(items.reduce((sum, item) => sum + item.calories, 0));
  const lead = items[0]?.name ?? "Meal";
  return items.length > 1 ? `${lead} and ${items.length - 1} more, ${calories} kcal` : `${lead}, ${calories} kcal`;
}

const MAX_BYTES = 8 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type UploadStatus =
  | { kind: "idle" }
  | { kind: "previewing"; url: string; base64: string; mime: string }
  | { kind: "analyzing"; url: string; base64: string; mime: string }
  | { kind: "analyzingText" }
  | { kind: "result"; url: string; items: MacroResult[]; modelUsed?: string }
  | { kind: "resultText"; items: MacroResult[]; modelUsed?: string }
  | { kind: "error"; message: string };

interface SpeechRecognitionResultLike {
  0?: { transcript?: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function FoodUpload({
  profileId,
  onAnalyzed,
}: {
  profileId: string;
  onAnalyzed: (items: MacroResult[], imageUrl: string, modelUsed?: string, notes?: string) => void;
}) {
  const apiKey = useGeminiApiKey(profileId);
  const scanDay = useGeminiQuotaDay();
  const scanUsage = useGeminiDailyScanUsage(profileId, scanDay);
  const excludedModels = GEMINI_MODELS.filter(model => scanUsage.counts[model] >= DAILY_MODEL_SCAN_LIMIT);
  const scansAvailable = excludedModels.length < GEMINI_MODELS.length;
  const [inputKey, setInputKey] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [isEditingKey, setIsEditingKey] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmingForget, setConfirmingForget] = useState(false);
  const [notes, setNotes] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const [status, setStatus] = useState<UploadStatus>({ kind: "idle" });
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => () => speechRef.current?.stop(), []);

  async function handleSaveKey(e: React.FormEvent) {
    e.preventDefault();
    const clean = inputKey.trim();
    if (!clean) {
      setKeyError("Please enter a Gemini API Key.");
      return;
    }
    setKeyError(null);
    setIsVerifying(true);

    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(clean, { action: "verify" }) });
      const data = (await res.json()) as { valid: boolean; error?: string; message?: string };

      if (!res.ok || !data.valid) {
        setKeyError(data.error || "Key validation failed.");
        setIsVerifying(false);
        return;
      }

      setSuccessMsg(data.message || "Key verified successfully.");
      setGeminiApiKey(profileId, clean);
      setTimeout(() => {
        setInputKey("");
        setIsVerifying(false);
        setIsEditingKey(false);
        setSuccessMsg(null);
      }, 600);
    } catch {
      setKeyError("Verification endpoint unreachable.");
      setIsVerifying(false);
    }
  }

  function handleFile(file: File) {
    if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
      setStatus({ kind: "error", message: "Please select an image file (PNG, JPG, WebP)." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setStatus({
        kind: "error",
        message: "Image size exceeds 8 MB limit.",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.split(",")[1] ?? "";
      setStatus({
        kind: "previewing",
        url: dataUrl,
        base64,
        mime: file.type,
      });
    };
    reader.onerror = () =>
      setStatus({ kind: "error", message: "Failed to read image." });
    reader.readAsDataURL(file);
  }

  function handlePastedFiles(items: DataTransferItemList): boolean {
    for (const item of Array.from(items)) {
      if (item.kind !== "file" || !SUPPORTED_IMAGE_TYPES.has(item.type)) continue;
      const file = item.getAsFile();
      if (!file) continue;
      handleFile(file);
      return true;
    }
    return false;
  }

  async function pastePhoto() {
    if (!navigator.clipboard?.read) {
      setStatus({ kind: "error", message: "Clipboard image access is not supported in this browser. Press Ctrl V or choose a photo instead." });
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => SUPPORTED_IMAGE_TYPES.has(type));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        handleFile(new File([blob], "pasted-meal", { type: imageType }));
        return;
      }
      setStatus({ kind: "error", message: "No supported image was found on the clipboard." });
    } catch {
      setStatus({ kind: "error", message: "Clipboard access was blocked. Press Ctrl V inside this card or choose a photo instead." });
    }
  }

  function toggleVoiceInput() {
    if (isListening) {
      speechRef.current?.stop();
      return;
    }
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceMessage("Voice input is not supported in this browser. You can type the food instead.");
      return;
    }
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setNotes((current) => `${current}${current ? " " : ""}${transcript}`.slice(0, 500));
      setVoiceMessage(transcript ? "Voice added to the description." : "No speech was detected.");
    };
    recognition.onerror = () => setVoiceMessage("Voice input could not be captured. Please try again or type the food.");
    recognition.onend = () => setIsListening(false);
    speechRef.current = recognition;
    setVoiceMessage("Listening now. Say the food and quantity.");
    setIsListening(true);
    recognition.start();
  }

  async function analyze() {
    if (status.kind !== "previewing") return;
    if (!scansAvailable) {
      setStatus({ kind: "error", message: "All Gemini request allowances are used for today." });
      return;
    }
    const { base64, mime, url } = status;

    setStatus({ kind: "analyzing", url, base64, mime });

    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(apiKey!, { action: "analyze", imageBase64: base64, mimeType: mime, notes, excludedModels }) });
      const data = (await res.json()) as
        | (GeminiAnalysisResponse & { error?: string })
        | { error: string };

      recordGeminiResponseUsage(profileId, scanDay, data);

      if (!res.ok || !("items" in data) || !Array.isArray(data.items)) {
        const message =
          ("error" in data && data.error) || "Analysis failed. Please try another photo.";
        setStatus({ kind: "error", message });
        notifyGeminiResult({ kind: "meal", ok: false, detail: message });
        return;
      }

      setStatus({
        kind: "result",
        url,
        items: data.items,
        modelUsed: data.usedModel,
      });
      notifyGeminiResult({ kind: "meal", ok: true, detail: mealNotificationDetail(data.items) });
      onAnalyzed(data.items, url, data.usedModel, notes.trim() || undefined);
    } catch {
      setStatus({
        kind: "error",
        message: "Network error during analysis.",
      });
      notifyGeminiResult({ kind: "meal", ok: false, detail: "Network error during analysis." });
    }
  }

  async function analyzeDescription() {
    const description = notes.trim();
    if (!description) {
      setVoiceMessage("Describe the food first. For example, 1 Mentos.");
      return;
    }
    if (!scansAvailable) {
      setStatus({ kind: "error", message: "All Gemini request allowances are used for today." });
      return;
    }
    setStatus({ kind: "analyzingText" });
    setVoiceMessage(null);
    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(apiKey!, { action: "analyze", notes: description, excludedModels }) });
      const data = (await res.json()) as
        | (GeminiAnalysisResponse & { error?: string })
        | { error: string };
      recordGeminiResponseUsage(profileId, scanDay, data);
      if (!res.ok || !("items" in data) || !Array.isArray(data.items)) {
        const message = ("error" in data && data.error) || "Analysis failed. Try a clearer food and quantity.";
        setStatus({ kind: "error", message });
        notifyGeminiResult({ kind: "meal", ok: false, detail: message });
        return;
      }
      setStatus({ kind: "resultText", items: data.items, modelUsed: data.usedModel });
      notifyGeminiResult({ kind: "meal", ok: true, detail: mealNotificationDetail(data.items) });
      onAnalyzed(data.items, "", data.usedModel, notes.trim() || undefined);
    } catch {
      setStatus({ kind: "error", message: "Network error during analysis." });
      notifyGeminiResult({ kind: "meal", ok: false, detail: "Network error during analysis." });
    }
  }

  function reset() {
    setStatus({ kind: "idle" });
    setNotes("");
    setVoiceMessage(null);
    setIsListening(false);
    speechRef.current?.stop();
    if (inputRef.current) inputRef.current.value = "";
  }

  if (!apiKey || isEditingKey) {
    return (
      <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-surface text-accent border border-border">
            <LockIcon className="h-3.5 w-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-text-primary">
              {apiKey ? "Update Gemini API Key" : "Gemini Required"}
            </h3>
            <p className="text-[11px] text-text-tertiary">
              Enter your Gemini API key to analyze food from photos or descriptions.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveKey} className="flex flex-col gap-2.5 pt-1">
          <PrivacyNotice />
          <input
            type="password"
            value={inputKey}
            onChange={(e) => setInputKey(e.target.value)}
            placeholder="Paste your Gemini API key"
            disabled={isVerifying}
            autoFocus
            className="h-9 w-full rounded border border-border bg-surface px-3 text-xs text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none"
          />

          <div className="flex items-center justify-between text-[11px]">
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              Get Free API Key (Google AI Studio)
              <ArrowRightIcon className="h-3.5 w-3.5" />
            </a>
            {apiKey && (
         <button
                type="button"
                disabled={isVerifying}
                onClick={() => {
                  setIsEditingKey(false);
                  setKeyError(null);
                }}
                className="text-text-tertiary hover:text-text-primary"
              >
                Cancel
              </button>
            )}
          </div>

          {keyError && (
            <div className="rounded bg-danger/10 p-2 text-xs text-danger border border-danger/20">
              {keyError}
            </div>
          )}

          {successMsg && (
            <div className="rounded bg-success/10 p-2 text-xs text-success border border-success/20">
              {successMsg}
            </div>
          )}

          <Button
            type="submit"
            size="sm"
            disabled={isVerifying}
            className="w-full"
          >
            {isVerifying ? "Verifying with Google..." : "Verify and Unlock"}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div
      data-testid="food-input-panel"
      className="flex flex-col gap-3"
      tabIndex={0}
      onPaste={(event) => {
        if (handlePastedFiles(event.clipboardData.items)) {
          event.preventDefault();
          setVoiceMessage("Clipboard photo added.");
        }
      }}
    >
      <div className="sr-only" aria-live="polite">
        {isVerifying ? "Verifying API key" : status.kind === "analyzing" ? "Analyzing photo" : status.kind === "analyzingText" ? "Analyzing description" : status.kind === "result" || status.kind === "resultText" ? "Analysis complete" : status.kind === "error" ? status.message : ""}
      </div>
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-success/15 bg-success/7 px-3 py-2 text-xs text-text-tertiary">
        <span className="flex items-center gap-1.5 font-medium text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          Gemini Ready
        </span>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setInputKey(apiKey);
              setIsEditingKey(true);
            }}
            className="text-[11px] text-text-tertiary transition-colors hover:text-text-primary"
          >
            Change key
          </button>
          <button type="button" onClick={() => setConfirmingForget(true)} className="text-[11px] text-text-tertiary hover:text-danger">Forget key</button>
        </div>
      </div>
      {confirmingForget && (
        <div role="alertdialog" aria-label="Forget API key" className="rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg p-3">
          <p className="text-xs font-medium text-danger">Forget your Gemini API key? You will need to enter it again to analyze food.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => { forgetGeminiKey(profileId); reset(); setConfirmingForget(false); }} className="rounded-[var(--radius-xs)] bg-danger/15 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/25">Forget key</button>
            <button type="button" onClick={() => setConfirmingForget(false)} className="rounded-[var(--radius-xs)] border border-border bg-surface-raised px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary">Cancel</button>
          </div>
        </div>
      )}
      <PrivacyNotice />

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />

      {status.kind === "idle" && (
        <div className="space-y-3">
          <div
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) handleFile(file);
            }}
            onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragLeave={(event) => { event.preventDefault(); setIsDragging(false); }}
            className={`group relative flex min-h-64 flex-col items-center justify-center overflow-hidden rounded-[var(--radius-lg)] border border-dashed p-6 text-center transition-all ${isDragging ? "border-accent bg-accent-muted/60" : "border-accent/35 bg-gradient-to-br from-accent/10 via-surface-raised to-surface hover:border-accent/55"}`}
          >
            <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full border-[24px] border-accent/6 transition-transform duration-500 group-hover:scale-110" />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-[var(--radius-lg)] border border-accent/25 bg-accent/12 text-accent shadow-[0_12px_35px_rgba(111,168,220,0.12)] transition-transform duration-300 group-hover:-translate-y-1"><CameraIcon className="h-7 w-7" /></div>
            <div className="relative mt-4">
              <p className="text-xs font-semibold uppercase tracking-[0.13em] text-accent">Primary input</p>
              <h3 className="mt-1 text-base font-semibold text-text-primary">{isDragging ? "Drop the meal photo here" : "Add a meal photo"}</h3>
              <p className="mx-auto mt-1 max-w-xs text-[10px] leading-relaxed text-text-tertiary">Choose a photo, paste one from the clipboard, or drop it here. PNG, JPG and WebP up to 8 MB.</p>
            </div>
            <div className="relative mt-5 grid w-full grid-cols-2 gap-2">
              <Button type="button" onClick={() => inputRef.current?.click()} variant="secondary" size="sm"><CameraIcon className="mr-1 h-3.5 w-3.5" />Choose photo</Button>
              <Button type="button" onClick={() => void pastePhoto()} variant="secondary" size="sm"><ClipboardIcon className="mr-1 h-3.5 w-3.5" />Paste photo</Button>
            </div>
            <p className="relative mt-3 text-[9px] text-text-quaternary">Ctrl V also works while this card is active</p>
          </div>

          <div className="flex items-center gap-3 py-1"><span className="h-px flex-1 bg-border" /><span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-quaternary">no photo needed</span><span className="h-px flex-1 bg-border" /></div>

          <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised/55 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-text-primary">Quick food description</p>
                <p className="mt-0.5 text-[10px] text-text-tertiary">For simple items such as 1 Mentos</p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface text-accent"><SparklesIcon className="h-3.5 w-3.5" /></span>
            </div>
            <label className="relative mt-3 block">
              <span className="sr-only">Food description</span>
              <textarea
                value={notes}
                onChange={(event) => { setNotes(event.target.value.slice(0, 500)); setVoiceMessage(null); }}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    void analyzeDescription();
                  }
                }}
                placeholder="Example: 1 Mentos"
                maxLength={500}
                rows={2}
                className="w-full resize-none rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2.5 pr-12 text-sm text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none"
              />
              <button type="button" onClick={toggleVoiceInput} aria-label={isListening ? "Stop voice input" : "Start voice input"} className={`absolute bottom-2.5 right-3 flex h-8 w-8 items-center justify-center rounded-full border transition-all ${isListening ? "animate-pulse border-danger/40 bg-danger/15 text-danger" : "border-border bg-surface-raised text-text-tertiary hover:border-accent/35 hover:text-accent"}`}>
                <MicrophoneIcon className="h-4 w-4" />
              </button>
            </label>
            {voiceMessage && <p role="status" className={`mt-2 text-[10px] ${isListening ? "text-accent" : "text-text-tertiary"}`}>{voiceMessage}</p>}
            <Button type="button" onClick={() => void analyzeDescription()} size="sm" className="mt-3 w-full" disabled={!notes.trim() || !scansAvailable}>
              <SparklesIcon className="mr-1 h-3.5 w-3.5" />
              Analyze description
            </Button>
          </div>
        </div>
      )}

      {(status.kind === "previewing" ||
        status.kind === "analyzing" ||
        status.kind === "result") && (
        <div className="flex flex-col gap-3">
          <div className="relative overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface-raised">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={status.url}
              alt="Meal preview"
              className="h-48 w-full object-cover"
            />
            {status.kind === "analyzing" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface-sunken/90 text-text-primary p-4">
                <div className="scanner-line" />
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-accent" />
                <p className="mt-2 text-xs font-medium text-text-primary">
                  Analyzing food items...
                </p>
              </div>
            )}
          </div>

          {status.kind === "result" && (
            <div className="flex items-center justify-between p-2.5 rounded bg-success-bg border border-success/20 text-xs">
              <span className="text-success font-medium flex items-center gap-1.5">
                <CheckIcon className="h-3.5 w-3.5" />
                Analysis Complete
              </span>
              {status.modelUsed && (
                <span className="font-mono text-text-secondary text-[11px]">
                  {status.modelUsed}
                </span>
              )}
            </div>
          )}

          {status.kind === "previewing" && (
            <>
              <label className="flex flex-col gap-1 text-xs text-text-secondary">
                Notes for Gemini
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value.slice(0, 500))}
                  placeholder="Example: This chocolate weighs 180 grams."
                  maxLength={500}
                  rows={2}
                  className="resize-none rounded border border-border bg-surface-raised px-3 py-2 text-xs text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none"
                />
              </label>
              <div className="flex gap-2">
              <Button onClick={analyze} size="sm" className="flex-1" disabled={!scansAvailable}>
                <SparklesIcon className="h-3.5 w-3.5 mr-1" />
                Analyze with Gemini
              </Button>
              <Button onClick={reset} variant="ghost" size="sm">
                Change Photo
              </Button>
              </div>
            </>
          )}
        </div>
      )}

      {status.kind === "analyzingText" && (
        <div className="relative overflow-hidden rounded-[var(--radius-md)] border border-accent/25 bg-gradient-to-br from-accent/10 via-surface to-surface p-6 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-accent/20 border-t-accent" />
          <p className="mt-3 text-sm font-semibold text-text-primary">Estimating nutrition</p>
          <p className="mt-1 text-[10px] text-text-tertiary">Gemini is reading your food description and quantity.</p>
        </div>
      )}

      {status.kind === "resultText" && (
        <div className="rounded-[var(--radius-md)] border border-success/25 bg-gradient-to-br from-success/10 via-surface to-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-success"><CheckIcon className="h-4 w-4" />Description analyzed</span>
            {status.modelUsed && <span className="font-mono text-[9px] text-text-tertiary">{status.modelUsed}</span>}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-text-tertiary">Review the estimate below before saving it to your day.</p>
        </div>
      )}

      {status.kind === "error" && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded bg-danger-bg p-3 text-xs text-danger border border-danger/20"
        >
          <p className="font-semibold">{status.message}</p>
          <div className="flex justify-end pt-1">
            <Button onClick={reset} variant="secondary" size="xs">
              Try Again
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
