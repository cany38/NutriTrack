"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

function Stat({ icon, value, label, onClick, tone = "text-text-primary" }: { icon: ReactNode; value: string; label: string; onClick: () => void; tone?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-surface px-3.5 py-2.5 text-left outline-none transition-colors active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-raised text-text-secondary" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0">
        <span className={`block truncate font-mono text-base font-semibold leading-tight tabular-nums ${tone}`}>{value}</span>
        <span className="block truncate text-xs leading-tight text-text-tertiary">{label}</span>
      </span>
    </button>
  );
}

const iconProps = {
  className: "h-[18px] w-[18px]",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** The day's side targets: steps, a planned workout, and the distance to the goal weight. */
export function DayStats({
  stepGoal,
  workoutMinutes,
  goalPercent,
  remainingDays,
  onOpenCheckIn,
  onOpenProgress,
  onOpenPlan,
}: {
  stepGoal: number;
  /** Set when the selected day has a scheduled workout. */
  workoutMinutes: number | null;
  goalPercent: number | null;
  remainingDays: number | null;
  onOpenCheckIn: () => void;
  onOpenProgress: () => void;
  onOpenPlan: () => void;
}) {
  const { t, number } = useI18n();

  const goalLabel = goalPercent === null
    ? t("stats.setGoal")
    : remainingDays === 0
      ? t("stats.goalReached")
      : remainingDays !== null
        ? t("stats.goalDaysLeft", { days: number(remainingDays) })
        : t("stats.towardGoal");

  return (
    <div className="grid grid-cols-2 gap-3">
      <Stat
        onClick={onOpenCheckIn}
        value={number(stepGoal)}
        label={t("stats.stepGoal")}
        icon={<svg {...iconProps}><path d="M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4zM15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z" /></svg>}
      />
      <Stat
        onClick={goalPercent === null ? onOpenPlan : onOpenProgress}
        value={goalPercent === null ? t("stats.goal") : number(goalPercent / 100, { style: "percent" })}
        label={goalLabel}
        tone={goalPercent === null ? "text-text-secondary" : "text-success"}
        icon={<svg {...iconProps}><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3.5" /></svg>}
      />
      {workoutMinutes !== null && (
        <div className="col-span-2">
          <Stat
            onClick={onOpenCheckIn}
            value={t("stats.workoutMinutes", { minutes: workoutMinutes })}
            label={t("stats.workoutDay")}
            tone="text-accent"
            icon={<svg {...iconProps}><path d="M6.5 9.5v5M17.5 9.5v5M3.5 11v2M20.5 11v2M6.5 12h11" /></svg>}
          />
        </div>
      )}
    </div>
  );
}
