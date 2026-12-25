"use client";

import { useCallback, useMemo, useState } from "react";
import type { Profile } from "@/lib/storage";
import { useActivityCheckIns, useEntries, useMeasurements } from "@/lib/storage";
import { buildHealthReportMarkdown, buildReportFileName } from "@/lib/report";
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

  const fileName = useMemo(() => buildReportFileName(undefined, "en"), []);

  const buildMarkdown = useCallback(() => {
    return buildHealthReportMarkdown({
      profile,
      measurements,
      entries,
      activityCheckIns: checkIns,
      locale: "en",
    });
  }, [profile, measurements, entries, checkIns]);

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
      setError("Could not download the file. Please try again.");
    }
  }, [buildMarkdown, fileName]);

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
      setError("Could not copy to the clipboard. Download the file and copy its text instead.");
    }
  }, [buildMarkdown]);

  return (
    <section
      aria-labelledby="report-export-title"
      className="fade-up relative overflow-hidden rounded-[var(--radius-lg)] border border-accent/18 bg-gradient-to-br from-[#0e1b29] via-surface to-surface shadow-[0_16px_40px_rgba(0,0,0,0.32)]"
      style={{ animationDelay: "80ms" }}
    >
      <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-accent/10 blur-[50px]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/30 to-transparent" />

      <div className="relative border-b border-border/70 px-5 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgba(111,168,220,0.6)]" />
                Export
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-success/20 bg-success/10 px-2.5 py-1 text-[10px] font-semibold text-success">
                <LockTiny className="h-3 w-3" />
                Anonymous and local
              </span>
            </div>
            <h2
              id="report-export-title"
              className="mt-3 text-[22px] font-bold leading-tight tracking-tight text-text-primary sm:text-2xl"
              style={{ fontFamily: "var(--font-display)", letterSpacing: "-0.02em" }}
            >
              AI report
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-secondary">
              Collects your full history into one Markdown file. Your profile name and technical identifiers are left out so you can paste the file directly into any AI chat for feedback.
            </p>
          </div>
          <div className="hidden shrink-0 items-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface-raised/40 p-2 sm:flex">
            <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-[#071019]">
              <DocumentIcon className="h-4 w-4" />
            </div>
            <div className="pr-2 text-left">
              <p className="font-mono text-[11px] font-bold leading-none text-text-primary">Markdown</p>
              <p className="mt-1 font-mono text-[10px] leading-none text-text-tertiary">AI ready</p>
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="group relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised/55 p-4 transition-colors hover:border-accent/20 hover:bg-surface-raised">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/15 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-accent/15 bg-accent/10 text-accent">
                <ScaleIcon className="h-4 w-4" />
              </span>
              <span className="rounded-full bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-text-secondary">{stats.measures} entries</span>
            </div>
            <p className="mt-3 text-xs font-semibold tracking-wide text-text-primary">Measurements</p>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Weight and body fat history across all dates.</p>
          </div>

          <div className="group relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised/55 p-4 transition-colors hover:border-success/20 hover:bg-surface-raised">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-success/15 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-success/15 bg-success/10 text-success">
                <MealsIcon className="h-4 w-4" />
              </span>
              <span className="rounded-full bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-text-secondary">
                {stats.meals} meals, {stats.days} days
              </span>
            </div>
            <p className="mt-3 text-xs font-semibold tracking-wide text-text-primary">Meals</p>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">All logged days included, photos omitted.</p>
          </div>

          <div className="group relative overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised/55 p-4 transition-colors hover:border-warning/20 hover:bg-surface-raised">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-warning/15 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-warning/15 bg-warning/10 text-warning">
                <StepsIcon className="h-4 w-4" />
              </span>
              <span className="rounded-full bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-text-secondary">{stats.activity} daily logs</span>
            </div>
            <p className="mt-3 text-xs font-semibold tracking-wide text-text-primary">Activity</p>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">Steps, workouts, caffeine and daily balance.</p>
          </div>
        </div>
      </div>

      <div className="relative grid gap-5 p-5 sm:p-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4">
          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised/35 p-4">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[#071019]">
                <CheckTiny className="h-3 w-3" />
              </span>
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-text-primary">Included sections</p>
              <span className="ml-auto hidden rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-text-tertiary sm:inline-flex">One file, full history</span>
            </div>
            <ul className="mt-3 grid gap-2 text-xs leading-relaxed text-text-secondary sm:grid-cols-2">
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Profile and goals
              </li>
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Calculated plan
              </li>
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Weight table
              </li>
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Daily intake summary
              </li>
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Meal details
              </li>
              <li className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-surface/60 px-2.5 py-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /> Activity logs
              </li>
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-text-tertiary">
              Starts with a short prompt for the AI assistant. Copy and paste it into a chat window to get an overview.
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-xs)] bg-surface-overlay text-text-tertiary">
                <DocumentIcon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-text-primary">{fileName}</span>
              <span className="hidden shrink-0 rounded-full bg-accent-muted px-2 py-1 font-mono text-[10px] font-semibold text-accent sm:inline-flex">.md</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-[var(--radius-sm)] border border-success/15 bg-success/8 px-3 py-3 text-xs leading-relaxed text-text-secondary">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
              <LockTiny className="h-3.5 w-3.5" />
            </span>
            <span>
              <span className="font-semibold text-text-primary">Privacy note:</span> The report is anonymous. Profile name, internal IDs, photos and your Gemini key are left out. Age and body metrics stay for nutrition context.
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="rounded-[var(--radius-md)] border border-accent/15 bg-gradient-to-br from-accent/10 via-surface-raised/50 to-surface-raised p-4">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-accent">Quick actions</p>
            <h3 className="mt-1 text-sm font-semibold leading-snug text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              Download or copy in one click
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-text-tertiary">
              Covers your entire history. You can still export a template report before logging entries.
            </p>

            <div className="mt-4 grid gap-2">
              <Button type="button" onClick={handleDownload} size="lg" className="w-full justify-center shadow-[0_10px_24px_rgba(111,168,220,0.18)]">
                <DownloadIcon className="h-4 w-4" />
                {downloaded ? "Downloaded" : "Download Markdown"}
              </Button>
              <Button type="button" onClick={handleCopy} variant="secondary" size="lg" className="w-full justify-center bg-surface text-text-primary hover:bg-surface-overlay">
                <ClipboardCheckIcon className="h-4 w-4 text-text-tertiary" />
                {copied ? "Copied" : "Copy to clipboard"}
              </Button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[var(--radius-sm)] bg-surface/70 px-2 py-2">
                <p className="font-mono text-xs font-bold text-text-primary">{stats.measures}</p>
                <p className="text-[10px] uppercase tracking-[0.08em] text-text-tertiary">measures</p>
              </div>
              <div className="rounded-[var(--radius-sm)] bg-surface/70 px-2 py-2">
                <p className="font-mono text-xs font-bold text-text-primary">{stats.meals}</p>
                <p className="text-[10px] uppercase tracking-[0.08em] text-text-tertiary">meals</p>
              </div>
              <div className="rounded-[var(--radius-sm)] bg-surface/70 px-2 py-2">
                <p className="font-mono text-xs font-bold text-text-primary">{stats.activity}</p>
                <p className="text-[10px] uppercase tracking-[0.08em] text-text-tertiary">activity</p>
              </div>
            </div>
          </div>

          {copied && (
            <div role="status" className="flex items-start gap-2.5 rounded-[var(--radius-sm)] border border-success/20 bg-success/10 px-3 py-3 text-xs font-medium leading-relaxed text-success">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-[#07130c]">
                <CheckTiny className="h-3 w-3" />
              </span>
              Report copied to your clipboard. Paste it into an AI chat to ask for an analysis.
            </div>
          )}
          {downloaded && !copied && (
            <div role="status" className="flex items-start gap-2.5 rounded-[var(--radius-sm)] border border-success/20 bg-success/10 px-3 py-3 text-xs font-medium leading-relaxed text-success">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-[#07130c]">
                <CheckTiny className="h-3 w-3" />
              </span>
              Report downloaded. Open the file and share its text with your assistant.
            </div>
          )}
          {error && (
            <div role="alert" className="rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg px-3 py-3 text-xs font-medium leading-relaxed text-danger">
              {error}
            </div>
          )}
          <p className="px-1 text-center text-[11px] leading-relaxed text-text-tertiary">
            Copy to the clipboard if you want to paste straight into a chat without saving a file.
          </p>
        </div>
      </div>
    </section>
  );
}
