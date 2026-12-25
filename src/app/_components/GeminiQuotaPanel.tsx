"use client";

import { useEffect, useState } from "react";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, GEMINI_MODEL_SHORT_LABELS, nextGeminiQuotaReset } from "@/lib/gemini-models";
import { useGeminiDailyScanUsage, useGeminiQuotaDay } from "@/lib/storage";
import { useI18n, type Translator } from "@/lib/i18n";

function formatResetCountdown(now: number, t: Translator["t"]): string {
  const totalMinutes = Math.max(0, Math.ceil((nextGeminiQuotaReset(new Date(now)).getTime() - now) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return t("quota.minutes", { minutes });
  if (minutes === 0) return t("quota.hours", { hours });
  return t("quota.hoursMinutes", { hours, minutes });
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function toneFor(remaining: number): { bar: string; text: string } {
  if (remaining === 0) return { bar: "bg-danger", text: "text-danger" };
  if (remaining <= 5) return { bar: "bg-warning", text: "text-warning" };
  return { bar: "bg-success", text: "text-success" };
}

/** How many Gemini requests are left today, in total and per model, and when the count resets. */
export function GeminiQuotaPanel({ profileId }: { profileId: string }) {
  const { t, dateTime } = useI18n();
  const day = useGeminiQuotaDay();
  const usage = useGeminiDailyScanUsage(profileId, day);
  const now = useNow();
  const resetAt = nextGeminiQuotaReset(new Date(now));
  const totalLimit = GEMINI_MODELS.length * DAILY_MODEL_SCAN_LIMIT;
  const totalUsed = GEMINI_MODELS.reduce((sum, model) => sum + usage.counts[model], 0);
  const totalRemaining = Math.max(0, totalLimit - totalUsed);
  const totalPercent = totalLimit > 0 ? (totalRemaining / totalLimit) * 100 : 0;
  const totalTone = toneFor(Math.ceil(totalRemaining / GEMINI_MODELS.length));

  return (
    <section aria-labelledby="quota-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="quota-title" className="text-[15px] font-semibold text-text-primary">{t("quota.title")}</h2>
          <p className="mt-0.5 text-[13px] text-text-tertiary">{t("quota.resetsIn", { time: formatResetCountdown(now, t) })}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className={`block font-mono text-3xl font-bold leading-none tabular-nums ${totalTone.text}`}>{totalRemaining}</span>
          <span className="mt-1 block text-xs text-text-tertiary">{t("quota.ofTotal", { total: totalLimit })}</span>
        </p>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-surface-overlay"
        role="progressbar"
        aria-label={t("quota.totalLabel")}
        aria-valuemin={0}
        aria-valuemax={totalLimit}
        aria-valuenow={totalRemaining}
      >
        <div className={`h-full rounded-full transition-[width] duration-300 ${totalTone.bar}`} style={{ width: `${totalPercent}%` }} />
      </div>

      <ul className="mt-4 grid grid-cols-3 gap-2">
        {GEMINI_MODELS.map((model) => {
          const remaining = Math.max(0, DAILY_MODEL_SCAN_LIMIT - usage.counts[model]);
          const tone = toneFor(remaining);
          return (
            <li
              key={model}
              className="rounded-[var(--radius-md)] bg-surface-raised px-3 py-2"
              aria-label={t("quota.modelLabel", { model, remaining, limit: DAILY_MODEL_SCAN_LIMIT })}
            >
              <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                <span className="text-xs text-text-tertiary">{GEMINI_MODEL_SHORT_LABELS[model]}</span>
                <span className={`text-sm font-semibold ${tone.text}`}>{remaining}</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-overlay" aria-hidden="true">
                <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${(remaining / DAILY_MODEL_SCAN_LIMIT) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-[13px] leading-relaxed text-text-tertiary">
        {t("quota.note", {
          perModel: DAILY_MODEL_SCAN_LIMIT,
          reset: dateTime(resetAt.toISOString(), { weekday: "short", hour: "numeric", minute: "2-digit" }),
        })}
      </p>
    </section>
  );
}
