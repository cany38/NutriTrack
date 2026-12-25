"use client";

import { useEffect, useState } from "react";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, GEMINI_MODEL_SHORT_LABELS, nextGeminiQuotaReset } from "@/lib/gemini-models";
import { useGeminiDailyScanUsage, useGeminiQuotaDay } from "@/lib/storage";
import { SparklesIcon } from "./ui";

function formatResetCountdown(now: number): string {
  const totalMinutes = Math.max(0, Math.ceil((nextGeminiQuotaReset(new Date(now)).getTime() - now) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function useResetCountdown(): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return formatResetCountdown(now);
}

function quotaTone(remaining: number): { bar: string; text: string; glow: string } {
  if (remaining === 0) return { bar: "bg-danger", text: "text-danger", glow: "bg-danger/15" };
  if (remaining <= 5) return { bar: "bg-warning", text: "text-warning", glow: "bg-warning/15" };
  return { bar: "bg-success", text: "text-success", glow: "bg-success/15" };
}

export function GeminiQuotaPanel({ profileId }: { profileId: string }) {
  const day = useGeminiQuotaDay();
  const usage = useGeminiDailyScanUsage(profileId, day);
  const resetCountdown = useResetCountdown();
  const resetLabel = nextGeminiQuotaReset().toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const totalLimit = GEMINI_MODELS.length * DAILY_MODEL_SCAN_LIMIT;
  const totalUsed = GEMINI_MODELS.reduce((sum, model) => sum + usage.counts[model], 0);
  const totalRemaining = Math.max(0, totalLimit - totalUsed);
  const totalPercent = totalLimit > 0 ? (totalRemaining / totalLimit) * 100 : 0;
  const totalTone = quotaTone(Math.ceil(totalRemaining / GEMINI_MODELS.length));

  return (
    <section aria-label="Daily Gemini request allowance" className="mt-3 overflow-hidden rounded-[var(--radius-lg)] border border-accent/15 bg-gradient-to-br from-surface via-surface to-accent/5 shadow-[0_14px_36px_rgba(0,0,0,0.16)]">
      <div className="relative overflow-hidden border-b border-border p-4">
        <div className={`pointer-events-none absolute right-0 top-0 h-24 w-24 translate-x-1/3 -translate-y-1/3 rounded-full blur-2xl ${totalTone.glow}`} />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
              <SparklesIcon className="h-3.5 w-3.5" />
              Daily Gemini requests
            </div>
            <p className="mt-2 text-xs text-text-tertiary">{GEMINI_MODELS.length} independent model allowances</p>
          </div>
          <div className="text-right">
            <p className={`font-mono text-3xl font-bold leading-none ${totalTone.text}`}>{totalRemaining}</p>
            <p className="mt-1 text-[10px] text-text-tertiary">of {totalLimit} left today</p>
            <p className="mt-0.5 text-[10px] text-text-tertiary">resets in {resetCountdown}</p>
          </div>
        </div>
        <div className="relative mt-4 h-3 overflow-hidden rounded-full border border-border bg-surface-sunken shadow-inner" role="progressbar" aria-label="Total requests remaining" aria-valuemin={0} aria-valuemax={totalLimit} aria-valuenow={totalRemaining}>
          <div className={`h-full rounded-full transition-all duration-300 ${totalTone.bar}`} style={{ width: `${totalPercent}%` }} />
        </div>
      </div>

      <div className="space-y-3 p-4">
        {GEMINI_MODELS.map(model => {
          const used = usage.counts[model];
          const remaining = Math.max(0, DAILY_MODEL_SCAN_LIMIT - used);
          const percent = (remaining / DAILY_MODEL_SCAN_LIMIT) * 100;
          const tone = quotaTone(remaining);
          return (
            <div key={model} aria-label={`${model}, ${remaining} of ${DAILY_MODEL_SCAN_LIMIT} requests left`}>
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`flex h-6 min-w-9 items-center justify-center rounded-[var(--radius-xs)] px-1.5 font-mono text-[10px] font-bold ${tone.glow} ${tone.text}`}>{GEMINI_MODEL_SHORT_LABELS[model]}</span>
                  <span className="truncate font-mono text-[10px] text-text-secondary">{model}</span>
                </div>
                <span className={`shrink-0 font-mono text-[11px] font-semibold ${tone.text}`}>{remaining} / {DAILY_MODEL_SCAN_LIMIT}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-overlay" role="progressbar" aria-label={`${model} requests remaining`} aria-valuemin={0} aria-valuemax={DAILY_MODEL_SCAN_LIMIT} aria-valuenow={remaining}>
                <div className={`h-full rounded-full transition-all duration-300 ${tone.bar}`} style={{ width: `${percent}%` }} />
              </div>
            </div>
          );
        })}
        <p className="border-t border-border pt-3 text-[10px] leading-relaxed text-text-tertiary">Counts Gemini requests made from this local profile. Gemini resets the allowance at midnight Pacific time. Next reset: {resetLabel}.</p>
      </div>
    </section>
  );
}
