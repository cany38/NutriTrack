"use client";

import { useEffect, useRef, useState } from "react";
import type { GeminiAnalysisResponse, MacroResult } from "@/lib/storage";
import { setGeminiApiKey, useGeminiApiKey, useGeminiDailyScanUsage, useGeminiQuotaDay } from "@/lib/storage";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
import { MAX_SOURCE_BYTES, prepareMealPhoto } from "@/lib/image-prep";
import { useI18n, type Translator } from "@/lib/i18n";
import { CameraIcon, CheckIcon, ClipboardIcon, LockIcon, MicrophoneIcon, SparklesIcon } from "./ui";
import { PrivacyNotice } from "./PrivacyNotice";

export function forgetGeminiKey(profileId: string, remove = setGeminiApiKey) { remove(profileId, null); }

function mealNotificationDetail(items: MacroResult[], t: Translator["t"]): string {
  const calories = Math.round(items.reduce((sum, item) => sum + item.calories, 0));
  const lead = items[0]?.name ?? t("review.defaultName");
  return items.length > 1
    ? t("upload.notify.multi", { name: lead, count: items.length - 1, kcal: calories })
    : t("upload.notify.single", { name: lead, kcal: calories });
}

const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type UploadStatus =
  | { kind: "idle" }
  | { kind: "preparing" }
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

function GalleryIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="9.5" r="1.6" />
      <path d="M20.5 15.5l-4.5-4.5-8.5 8.5" />
    </svg>
  );
}

const primaryButton =
  "flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-base font-semibold text-[#071019] outline-none transition-transform active:scale-[0.98] disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
const quietButton =
  "flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium text-text-secondary outline-none transition-colors active:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent";
const textArea =
  "w-full resize-none rounded-[var(--radius-lg)] border border-border bg-surface-raised px-4 py-3 text-base text-text-primary outline-none placeholder:text-text-quaternary focus:border-accent";

export function FoodUpload({
  profileId,
  onAnalyzed,
}: {
  profileId: string;
  onAnalyzed: (items: MacroResult[], imageUrl: string, modelUsed?: string, notes?: string) => void;
}) {
  const { t, message, language } = useI18n();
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

  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const [status, setStatus] = useState<UploadStatus>({ kind: "idle" });
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => () => speechRef.current?.stop(), []);

  async function handleSaveKey(e: React.FormEvent) {
    e.preventDefault();
    const clean = inputKey.trim();
    if (!clean) {
      setKeyError(t("upload.key.empty"));
      return;
    }
    setKeyError(null);
    setIsVerifying(true);

    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(clean, { action: "verify" }) });
      const data = (await res.json()) as { valid: boolean; error?: string; message?: string; warning?: string };

      if (!res.ok || !data.valid) {
        setKeyError(data.error ? message(data.error) : t("upload.key.failed"));
        setIsVerifying(false);
        return;
      }

      setSuccessMsg(data.warning ? message(data.warning) : t("upload.key.success"));
      setGeminiApiKey(profileId, clean);
      setTimeout(() => {
        setInputKey("");
        setIsVerifying(false);
        setIsEditingKey(false);
        setSuccessMsg(null);
      }, 600);
    } catch {
      setKeyError(t("upload.key.unreachable"));
      setIsVerifying(false);
    }
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setStatus({ kind: "error", message: t("upload.error.type") });
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setStatus({ kind: "error", message: t("upload.error.size") });
      return;
    }
    setStatus({ kind: "preparing" });
    try {
      const photo = await prepareMealPhoto(file);
      if (!SUPPORTED_IMAGE_TYPES.has(photo.mime) || !photo.base64) {
        setStatus({ kind: "error", message: t("upload.error.type") });
        return;
      }
      setStatus({ kind: "previewing", url: photo.dataUrl, base64: photo.base64, mime: photo.mime });
    } catch {
      setStatus({ kind: "error", message: t("upload.error.read") });
    }
  }

  function handlePastedFiles(items: DataTransferItemList): boolean {
    for (const item of Array.from(items)) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (!file) continue;
      void handleFile(file);
      return true;
    }
    return false;
  }

  async function pastePhoto() {
    if (!navigator.clipboard?.read) {
      setStatus({ kind: "error", message: t("upload.error.clipboardUnsupported") });
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        await handleFile(new File([blob], "pasted-meal", { type: imageType }));
        return;
      }
      setStatus({ kind: "error", message: t("upload.error.clipboardEmpty") });
    } catch {
      setStatus({ kind: "error", message: t("upload.error.clipboardBlocked") });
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
      setVoiceMessage(t("upload.voice.unsupported"));
      return;
    }
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = language === "tr" ? "tr-TR" : navigator.language || "en-US";
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setNotes((current) => `${current}${current ? " " : ""}${transcript}`.slice(0, 500));
      setVoiceMessage(transcript ? t("upload.voice.added") : t("upload.voice.none"));
    };
    recognition.onerror = () => setVoiceMessage(t("upload.voice.failed"));
    recognition.onend = () => setIsListening(false);
    speechRef.current = recognition;
    setVoiceMessage(t("upload.voice.listening"));
    setIsListening(true);
    recognition.start();
  }

  async function analyze() {
    if (status.kind !== "previewing") return;
    if (!scansAvailable) {
      setStatus({ kind: "error", message: t("upload.error.allowance") });
      return;
    }
    const { base64, mime, url } = status;

    setStatus({ kind: "analyzing", url, base64, mime });

    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(apiKey!, { action: "analyze", imageBase64: base64, mimeType: mime, notes, excludedModels, language }) });
      const data = (await res.json()) as
        | (GeminiAnalysisResponse & { error?: string })
        | { error: string };

      recordGeminiResponseUsage(profileId, scanDay, data);

      if (!res.ok || !("items" in data) || !Array.isArray(data.items)) {
        const text = ("error" in data && data.error) ? message(data.error) : t("upload.error.photoFailed");
        setStatus({ kind: "error", message: text });
        notifyGeminiResult({ kind: "meal", ok: false, detail: text });
        return;
      }

      setStatus({ kind: "result", url, items: data.items, modelUsed: data.usedModel });
      notifyGeminiResult({ kind: "meal", ok: true, detail: mealNotificationDetail(data.items, t) });
      onAnalyzed(data.items, url, data.usedModel, notes.trim() || undefined);
    } catch {
      setStatus({ kind: "error", message: t("upload.error.network") });
      notifyGeminiResult({ kind: "meal", ok: false, detail: t("upload.error.network") });
    }
  }

  async function analyzeDescription() {
    const description = notes.trim();
    if (!description) {
      setVoiceMessage(t("upload.describe.first"));
      return;
    }
    if (!scansAvailable) {
      setStatus({ kind: "error", message: t("upload.error.allowance") });
      return;
    }
    setStatus({ kind: "analyzingText" });
    setVoiceMessage(null);
    try {
      const res = await fetch("/api/analyze", { method: "POST", ...buildGeminiRequest(apiKey!, { action: "analyze", notes: description, excludedModels, language }) });
      const data = (await res.json()) as
        | (GeminiAnalysisResponse & { error?: string })
        | { error: string };
      recordGeminiResponseUsage(profileId, scanDay, data);
      if (!res.ok || !("items" in data) || !Array.isArray(data.items)) {
        const text = ("error" in data && data.error) ? message(data.error) : t("upload.error.textFailed");
        setStatus({ kind: "error", message: text });
        notifyGeminiResult({ kind: "meal", ok: false, detail: text });
        return;
      }
      setStatus({ kind: "resultText", items: data.items, modelUsed: data.usedModel });
      notifyGeminiResult({ kind: "meal", ok: true, detail: mealNotificationDetail(data.items, t) });
      onAnalyzed(data.items, "", data.usedModel, notes.trim() || undefined);
    } catch {
      setStatus({ kind: "error", message: t("upload.error.network") });
      notifyGeminiResult({ kind: "meal", ok: false, detail: t("upload.error.network") });
    }
  }

  function reset() {
    setStatus({ kind: "idle" });
    setNotes("");
    setVoiceMessage(null);
    setIsListening(false);
    speechRef.current?.stop();
    if (galleryRef.current) galleryRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  }

  if (!apiKey || isEditingKey) {
    return (
      <section aria-labelledby="gemini-key-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-muted text-accent">
            <LockIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 id="gemini-key-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              {apiKey ? t("upload.key.updateTitle") : t("upload.key.title")}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-secondary">{t("upload.key.body")}</p>
          </div>
        </div>

        <ol className="mt-4 space-y-2 text-sm text-text-secondary">
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-raised font-mono text-xs font-semibold text-text-primary">1</span>
            <span>
              {t("upload.key.step1")}{" "}
              <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline underline-offset-4">
                {t("upload.key.link")}
              </a>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-raised font-mono text-xs font-semibold text-text-primary">2</span>
            <span>{t("upload.key.step2")}</span>
          </li>
        </ol>

        <form onSubmit={handleSaveKey} className="mt-4 flex flex-col gap-3">
          <label className="block">
            <span className="text-sm font-medium text-text-secondary">{t("upload.key.label")}</span>
            <input
              type="password"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="Paste your Gemini API key"
              disabled={isVerifying}
              autoComplete="off"
              className="mt-1.5 h-12 w-full rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 text-base text-text-primary outline-none placeholder:text-text-quaternary focus:border-accent"
            />
          </label>

          {keyError && <p role="alert" className="rounded-[var(--radius-md)] bg-danger/10 p-3 text-sm text-danger">{keyError}</p>}
          {successMsg && <p role="status" className="rounded-[var(--radius-md)] bg-success/10 p-3 text-sm text-success">{successMsg}</p>}

          <button type="submit" disabled={isVerifying} className={primaryButton}>
            {isVerifying ? t("upload.key.verifying") : t("upload.key.verify")}
          </button>
          {apiKey && (
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => {
                setIsEditingKey(false);
                setKeyError(null);
              }}
              className={`${quietButton} w-full`}
            >
              {t("common.cancel")}
            </button>
          )}
          <PrivacyNotice />
        </form>
      </section>
    );
  }

  const busy = status.kind === "preparing" || status.kind === "analyzing" || status.kind === "analyzingText";

  return (
    <div
      data-testid="food-input-panel"
      className="flex flex-col gap-4"
      onPaste={(event) => {
        if (handlePastedFiles(event.clipboardData.items)) {
          event.preventDefault();
          setVoiceMessage(t("upload.photo.pasted"));
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file && status.kind === "idle") void handleFile(file);
      }}
      onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
      onDragLeave={(event) => { event.preventDefault(); setIsDragging(false); }}
    >
      <div className="sr-only" aria-live="polite">
        {status.kind === "analyzing"
          ? t("upload.analyzing.photo")
          : status.kind === "analyzingText"
            ? t("upload.analyzing.text")
            : status.kind === "result" || status.kind === "resultText"
              ? t("upload.done.hint")
              : status.kind === "error"
                ? status.message
                : ""}
      </div>

      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
        }}
      />

      {status.kind === "idle" && (
        <>
          <section
            aria-labelledby="photo-input-title"
            className={`rounded-[var(--radius-xl)] border p-5 transition-colors ${isDragging ? "border-accent bg-accent-muted" : "border-border bg-surface"}`}
          >
            <h2 id="photo-input-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              {isDragging ? t("upload.photo.drop") : t("upload.photo.title")}
            </h2>
            <p className="mt-1 text-sm text-text-tertiary">{t("upload.photo.hint")}</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] bg-accent text-[#071019] outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <CameraIcon className="h-8 w-8" />
                <span className="text-[15px] font-semibold">{t("upload.photo.take")}</span>
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-border bg-surface-raised text-text-primary outline-none transition-colors active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
              >
                <GalleryIcon className="h-8 w-8 text-accent" />
                <span className="text-[15px] font-semibold">{t("upload.photo.choose")}</span>
              </button>
            </div>
            <button type="button" onClick={() => void pastePhoto()} className={`${quietButton} mt-2 w-full`}>
              <ClipboardIcon className="h-4 w-4" />
              {t("upload.photo.paste")}
            </button>
          </section>

          <div className="flex items-center gap-3 px-2" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            <span className="text-[13px] font-medium text-text-tertiary">{t("upload.or")}</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <section aria-labelledby="describe-input-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
            <h2 id="describe-input-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              {t("upload.describe.title")}
            </h2>
            <p className="mt-1 text-sm text-text-tertiary">{t("upload.describe.hint")}</p>
            <label className="relative mt-4 block">
              <span className="sr-only">{t("upload.describe.label")}</span>
              <textarea
                value={notes}
                onChange={(event) => { setNotes(event.target.value.slice(0, 500)); setVoiceMessage(null); }}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                    event.preventDefault();
                    void analyzeDescription();
                  }
                }}
                placeholder={t("upload.describe.placeholder")}
                maxLength={500}
                rows={3}
                className={`${textArea} pr-16`}
              />
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={isListening ? t("upload.voice.stop") : t("upload.voice.start")}
                aria-pressed={isListening}
                className={`absolute bottom-2.5 right-2.5 flex h-11 w-11 items-center justify-center rounded-full border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${isListening ? "animate-pulse border-danger/40 bg-danger/15 text-danger" : "border-border bg-surface text-text-secondary active:text-accent"}`}
              >
                <MicrophoneIcon className="h-5 w-5" />
              </button>
            </label>
            {voiceMessage && <p role="status" className={`mt-2 text-[13px] ${isListening ? "text-accent" : "text-text-tertiary"}`}>{voiceMessage}</p>}
            <button type="button" onClick={() => void analyzeDescription()} disabled={!notes.trim() || !scansAvailable} className={`${primaryButton} mt-4`}>
              <SparklesIcon className="h-5 w-5" />
              {t("upload.describe.estimate")}
            </button>
          </section>
        </>
      )}

      {status.kind === "preparing" && (
        <div className="flex min-h-40 flex-col items-center justify-center rounded-[var(--radius-xl)] border border-border bg-surface p-6 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent/20 border-t-accent" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-text-secondary">{t("upload.preparing")}</p>
        </div>
      )}

      {(status.kind === "previewing" || status.kind === "analyzing" || status.kind === "result") && (
        <section className="overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={status.url} alt={t("upload.preview.alt")} className="h-64 w-full object-cover" />
            {status.kind === "analyzing" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface-sunken/85 p-4 text-center">
                <div className="scanner-line" />
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-accent" aria-hidden="true" />
                <p className="mt-3 text-base font-semibold text-text-primary">{t("upload.analyzing.photo")}</p>
                <p className="mt-1 text-[13px] text-text-secondary">{t("upload.analyzing.photoHint")}</p>
              </div>
            )}
          </div>

          {status.kind === "result" && (
            <p className="flex items-center gap-2 p-4 text-[15px] font-semibold text-success">
              <CheckIcon className="h-5 w-5" />
              {t("upload.done.photo")}
            </p>
          )}

          {status.kind === "previewing" && (
            <div className="space-y-4 p-5">
              <label className="block">
                <span className="text-sm font-medium text-text-secondary">{t("upload.preview.notesLabel")}</span>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value.slice(0, 500))}
                  placeholder={t("upload.preview.notesPlaceholder")}
                  maxLength={500}
                  rows={2}
                  className={`${textArea} mt-1.5`}
                />
              </label>
              <button type="button" onClick={() => void analyze()} disabled={!scansAvailable} className={primaryButton}>
                <SparklesIcon className="h-5 w-5" />
                {t("upload.preview.analyze")}
              </button>
              <button type="button" onClick={reset} className={`${quietButton} w-full`}>
                {t("upload.preview.change")}
              </button>
            </div>
          )}
        </section>
      )}

      {status.kind === "analyzingText" && (
        <div className="flex min-h-40 flex-col items-center justify-center rounded-[var(--radius-xl)] border border-accent/25 bg-surface p-6 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent/20 border-t-accent" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-text-primary">{t("upload.analyzing.text")}</p>
          <p className="mt-1 text-[13px] text-text-tertiary">{t("upload.analyzing.textHint")}</p>
        </div>
      )}

      {status.kind === "resultText" && (
        <p className="flex items-center gap-2 rounded-[var(--radius-xl)] border border-success/25 bg-surface p-4 text-[15px] font-semibold text-success">
          <CheckIcon className="h-5 w-5" />
          {t("upload.done.text")}
        </p>
      )}

      {status.kind === "error" && (
        <div role="alert" className="rounded-[var(--radius-xl)] border border-danger/30 bg-danger/[0.08] p-5">
          <p className="text-[15px] font-semibold text-danger">{status.message}</p>
          <button type="button" onClick={reset} className={`${primaryButton} mt-4`}>
            {t("upload.retry")}
          </button>
        </div>
      )}

      {!busy && (
        <div className="rounded-[var(--radius-xl)] border border-border bg-surface/60 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="flex items-center gap-2 text-sm font-medium text-success">
              <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
              {t("upload.ready")}
            </span>
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  setInputKey(apiKey);
                  setIsEditingKey(true);
                }}
                className={quietButton}
              >
                {t("upload.changeKey")}
              </button>
              <button type="button" onClick={() => setConfirmingForget(true)} className={`${quietButton} active:text-danger`}>
                {t("upload.forgetKey")}
              </button>
            </div>
          </div>
          {confirmingForget && (
            <div role="alertdialog" aria-label={t("upload.forgetKey")} className="mt-2 rounded-[var(--radius-lg)] border border-danger/25 bg-danger/[0.08] p-4">
              <p className="text-sm font-medium text-danger">{t("upload.forgetConfirm")}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => { forgetGeminiKey(profileId); reset(); setConfirmingForget(false); }}
                  className="flex h-11 items-center rounded-full bg-danger/20 px-5 text-sm font-semibold text-danger outline-none focus-visible:ring-2 focus-visible:ring-danger"
                >
                  {t("upload.forgetKey")}
                </button>
                <button type="button" onClick={() => setConfirmingForget(false)} className={quietButton}>
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
          <div className="mt-2">
            <PrivacyNotice />
          </div>
        </div>
      )}
    </div>
  );
}
