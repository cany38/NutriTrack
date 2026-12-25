"use client";

import { useCallback, useMemo, useState } from "react";
import type { Profile } from "@/lib/storage";
import { useActivityCheckIns, useEntries, useMeasurements } from "@/lib/storage";
import { buildHealthReportMarkdown, buildReportFileName } from "@/lib/report";
import { useI18n } from "@/lib/i18n";
import { Button } from "./ui";

function DocumentIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 3.75h6l5.25 5.25V19.5a2.25 2.25 0 01-2.25 2.25H7.5a2.25 2.25 0 01-2.25-2.25V6A2.25 2.25 0 017.5 3.75z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 3.75V9A2.25 2.25 0 0015.75 11.25H21" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 15.5h6M9 18h5.5" />
    </svg>
  );
}

function DownloadIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v11.25M8.25 12.75L12 16.5l3.75-3.75M3.75 19.5h16.5" />
    </svg>
  );
}

function ClipboardCheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5.25H6.75A2.25 2.25 0 004.5 7.5v9A2.25 2.25 0 006.75 19.5h10.5A2.25 2.25 0 0021 17.25v-9A2.25 2.25 0 0018.75 6H15" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 3.75A1.5 1.5 0 0110.5 2.25h3A1.5 1.5 0 0115 3.75v1.5H9v-1.5z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 13.5l2.25 2.25 4.5-4.5" />
    </svg>
  );
}

function ScaleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5v17M5 7h14M7.5 7l-3 6h6l-3-6zM16.5 7l-3 6h6l-3-6z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 19.5h16" />
    </svg>
  );
}

function MealsIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 3.75v6a2.25 2.25 0 002.25 2.25V20.25M4.5 3.75v4.5a3 3 0 006 0v-4.5M17.25 3.75c1.5 0 2.25 1.5 2.25 3.75v5.25h-4.5V7.5c0-2.25.75-3.75 2.25-3.75zM17.25 12.75v7.5" />
    </svg>
  );
}

function StepsIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.3 11.1l3 2.6M8.8 16.2l2.5 1.9" />
    </svg>
  );
}

function LockTiny({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
    </svg>
  );
}

function CheckTiny({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

export default function ReportExport({ profile }: { profile: Profile }) {
  const { t, language } = useI18n();
  const entries = useEntries(profile.id);
  const measurements = useMeasurements(profile.id);
  const checkIns = useActivityCheckIns(profile.id);
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const days = new Set(entries.map((e) => e.day)).size;
    return {
      meals: entries.length,
      days,
      measures: measurements.length,
      activity: checkIns.length,
    };
  }, [entries, measurements, checkIns]);

  const fileName = useMemo(() => buildReportFileName(undefined, language), [language]);

  const buildMarkdown = useCallback(() => {
    return buildHealthReportMarkdown({
      profile,
      measurements,
      entries,
      activityCheckIns: checkIns,
      locale: language,
    });
  }, [profile, measurements, entries, checkIns, language]);

  const handleDownload = useCallback(() => {
    try {
      setError(null);
      const markdown = buildMarkdown();
      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2500);
    } catch {
      setError(t("report.error.download"));
    }
  }, [buildMarkdown, fileName, t]);

  const handleCopy = useCallback(async () => {
    try {
      setError(null);
      const markdown = buildMarkdown();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(markdown);
      } else {
        const area = document.createElement("textarea");
        area.value = markdown;
        area.setAttribute("readonly", "");
        area.style.position = "absolute";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(t("report.error.copy"));
    }
  }, [buildMarkdown, t]);

  return (
    <section
      aria-labelledby="report-export-title"
      className="space-y-4 rounded-[var(--radius-xl)] border border-border bg-surface p-5"
    >
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-success/20 bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success">
            <LockTiny className="h-3 w-3" />
            {t("report.badge.anonymous")}
          </span>
          <span className="inline-flex items-center rounded-full border border-border bg-surface-raised px-2.5 py-0.5 text-xs text-text-tertiary">
            {t("report.badge.format")}
          </span>
        </div>
        <h2
          id="report-export-title"
          className="mt-2 text-lg font-bold text-text-primary"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {t("report.title")}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-text-tertiary">
          {t("report.desc")}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-accent/15 bg-accent/10 text-accent">
              <ScaleIcon className="h-4 w-4" />
            </span>
            <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-text-secondary">
              {t("report.stats.measuresCount", { count: stats.measures })}
            </span>
          </div>
          <p className="mt-2.5 text-sm font-semibold text-text-primary">{t("report.stats.measures")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-text-tertiary">{t("report.stats.measuresDesc")}</p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-success/15 bg-success/10 text-success">
              <MealsIcon className="h-4 w-4" />
            </span>
            <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-text-secondary">
              {t("report.stats.mealsCount", { count: stats.meals, days: stats.days })}
            </span>
          </div>
          <p className="mt-2.5 text-sm font-semibold text-text-primary">{t("report.stats.meals")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-text-tertiary">{t("report.stats.mealsDesc")}</p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-warning/15 bg-warning/10 text-warning">
              <StepsIcon className="h-4 w-4" />
            </span>
            <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-text-secondary">
              {t("report.stats.activityCount", { count: stats.activity })}
            </span>
          </div>
          <p className="mt-2.5 text-sm font-semibold text-text-primary">{t("report.stats.activity")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-text-tertiary">{t("report.stats.activityDesc")}</p>
        </div>
      </div>

      <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4">
        <div className="flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[#071019]">
            <CheckTiny className="h-3 w-3" />
          </span>
          <p className="text-xs font-bold uppercase tracking-wider text-text-primary">{t("report.content.title")}</p>
        </div>
        <ul className="mt-3 grid gap-2 text-xs leading-relaxed text-text-secondary sm:grid-cols-2">
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.profile")}
          </li>
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.plan")}
          </li>
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.weightTable")}
          </li>
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.intakeSummary")}
          </li>
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.mealDetails")}
          </li>
          <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface px-2.5 py-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> {t("report.content.activityLogs")}
          </li>
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-text-tertiary">
          {t("report.content.promptNote")}
        </p>
        <div className="mt-3 flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-xs)] bg-surface-overlay text-text-tertiary">
            <DocumentIcon className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium tabular-nums text-text-primary">{fileName}</span>
          <span className="shrink-0 rounded-full bg-accent-muted px-2 py-0.5 font-mono text-xs font-semibold text-accent">.md</span>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-success/15 bg-success/8 px-3.5 py-3 text-xs leading-relaxed text-text-secondary">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
          <LockTiny className="h-3.5 w-3.5" />
        </span>
        <span>
          <span className="font-semibold text-text-primary">{t("report.privacy.label")}</span> {t("report.privacy.text")}
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          onClick={handleDownload}
          size="lg"
          className="w-full justify-center"
        >
          <DownloadIcon className="h-4 w-4" />
          {downloaded ? t("report.action.downloaded") : t("report.action.download")}
        </Button>
        <Button
          type="button"
          onClick={handleCopy}
          variant="secondary"
          size="lg"
          className="w-full justify-center"
        >
          <ClipboardCheckIcon className="h-4 w-4 text-text-tertiary" />
          {copied ? t("report.action.copied") : t("report.action.copy")}
        </Button>
      </div>

      {copied && (
        <div role="status" className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-success/20 bg-success/10 px-3.5 py-3 text-xs font-medium leading-relaxed text-success">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-[#07130c]">
            <CheckTiny className="h-3 w-3" />
          </span>
          {t("report.copiedToast")}
        </div>
      )}

      {downloaded && !copied && (
        <div role="status" className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-success/20 bg-success/10 px-3.5 py-3 text-xs font-medium leading-relaxed text-success">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-[#07130c]">
            <CheckTiny className="h-3 w-3" />
          </span>
          {t("report.downloadedToast")}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-[var(--radius-lg)] border border-danger/20 bg-danger-bg px-3.5 py-3 text-xs font-medium leading-relaxed text-danger">
          {error}
        </div>
      )}

      <p className="text-center text-xs leading-relaxed text-text-tertiary">
        {t("report.copyTip")}
      </p>
    </section>
  );
}
