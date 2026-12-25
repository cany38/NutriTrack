"use client";

import { useState, type ReactNode } from "react";
import { activityPlanForLevel, isScheduledWorkoutDay } from "@/lib/activity";
import type { Profile } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import RecipeRecommendationPanel from "./RecipeRecommendationPanel";
import WorkoutRecommendationPanel from "./WorkoutRecommendationPanel";

export type CoachMode = "recipe" | "workout";

export const COACH_MODES: ReadonlyArray<{ id: CoachMode; label: string }> = [
  { id: "recipe", label: "Recipes" },
  { id: "workout", label: "Workout" },
];
export const DEFAULT_COACH_MODE: CoachMode = "recipe";

function RecipeIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 4.5v5.25a2.75 2.75 0 002.75 2.75V20M4 4.5v4a3.5 3.5 0 007 0v-4M17 4.5c1.65 0 2.5 1.7 2.5 4.2v5.05H15.2V8.7c0-2.5.85-4.2 1.8-4.2zM17.35 13.75V20" />
    </svg>
  );
}

function WorkoutIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 9v6M16.5 9v6M4.5 10.5v3M19.5 10.5v3M7.5 12h9" />
    </svg>
  );
}

function ContextValue({
  label,
  value,
  tone = "accent",
}: {
  label: string;
  value: string;
  tone?: "accent" | "success" | "warning";
}) {
  const toneClass = tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-accent";
  return (
    <div className="min-w-0 border-l border-border pl-3">
      <p className="text-xs font-medium text-text-tertiary">{label}</p>
      <p className={`mt-0.5 truncate font-mono text-xs font-semibold tabular-nums ${toneClass}`}>{value}</p>
    </div>
  );
}

function ToolChoice({
  id,
  selected,
  icon,
  title,
  description,
  status,
  statusTone,
  onSelect,
}: {
  id: CoachMode;
  selected: boolean;
  icon: ReactNode;
  title: string;
  description: string;
  status: string;
  statusTone: "success" | "accent" | "warning";
  onSelect: () => void;
}) {
  const statusClass = statusTone === "success" ? "text-success" : statusTone === "warning" ? "text-warning" : "text-accent";
  return (
    <button
      type="button"
      role="tab"
      id={`coach-${id}-tab`}
      aria-selected={selected}
      aria-controls={`coach-${id}-panel`}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      className={`group relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-[var(--radius-md)] border px-4 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
        selected
          ? "border-accent/35 bg-accent/10"
          : "border-border bg-surface-raised hover:border-border-strong hover:bg-surface-raised/75"
      }`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border ${
          selected
            ? "border-accent/25 bg-accent/15 text-accent"
            : "border-border bg-surface text-text-tertiary group-hover:text-text-primary"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <span className={`text-sm font-semibold ${selected ? "text-text-primary" : "text-text-secondary"}`}>
            {title}
          </span>
          <span className={`text-xs font-semibold ${statusClass}`}>{status}</span>
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-text-tertiary">{description}</span>
      </span>
    </button>
  );
}

export default function CoachPanel({
  profile,
  day: selectedDay,
  remainingCalories,
  onOpenSettings,
}: {
  profile: Profile;
  day: string;
  remainingCalories: number;
  onOpenSettings: () => void;
}) {
  const { t, day: formatDay } = useI18n();
  const [mode, setMode] = useState<CoachMode>(DEFAULT_COACH_MODE);
  const routine = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);
  const scheduledWorkout = isScheduledWorkoutDay(selectedDay, routine);
  const safeRemainingCalories = Math.max(0, Math.floor(remainingCalories));

  return (
    <div className="space-y-4" data-testid="coach-panel">
      <section
        className="rounded-[var(--radius-xl)] border border-border bg-surface p-5"
        aria-labelledby="coach-panel-title"
      >
        <div className="space-y-4">
          <div>
            <h2
              id="coach-panel-title"
              className="text-lg font-bold text-text-primary"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {t("coach.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-text-tertiary">
              {t("coach.subtitle")}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <ContextValue
                label={t("coach.selectedDay")}
                value={formatDay(selectedDay, { weekday: "short", day: "numeric", month: "short" })}
              />
              <ContextValue
                label={t("coach.caloriesLeft")}
                value={t("coach.kcal", { kcal: safeRemainingCalories })}
                tone={safeRemainingCalories > 0 ? "success" : "warning"}
              />
              <div className="col-span-2 sm:col-span-1">
                <ContextValue
                  label={t("coach.training")}
                  value={
                    scheduledWorkout
                      ? t("coach.trainingPlanned", { minutes: routine.workoutMinutes })
                      : t("coach.recoveryDay")
                  }
                  tone={scheduledWorkout ? "accent" : "success"}
                />
              </div>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Recipe and workout tools"
            aria-orientation="vertical"
            className="space-y-2 pt-1"
            onKeyDown={(event) => {
              const currentIndex = COACH_MODES.findIndex((item) => item.id === mode);
              let nextIndex = currentIndex;
              if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % COACH_MODES.length;
              if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + COACH_MODES.length) % COACH_MODES.length;
              if (event.key === "Home") nextIndex = 0;
              if (event.key === "End") nextIndex = COACH_MODES.length - 1;
              if (nextIndex === currentIndex) return;
              event.preventDefault();
              const nextMode = COACH_MODES[nextIndex].id;
              setMode(nextMode);
              document.getElementById(`coach-${nextMode}-tab`)?.focus();
            }}
          >
            <ToolChoice
              id="recipe"
              selected={mode === "recipe"}
              icon={<RecipeIcon />}
              title={t("coach.tab.recipe")}
              description={t("coach.tab.recipeDesc")}
              status={
                safeRemainingCalories > 0
                  ? t("coach.tab.recipeAvailable", { kcal: safeRemainingCalories })
                  : t("coach.tab.recipeZero")
              }
              statusTone={safeRemainingCalories > 0 ? "success" : "warning"}
              onSelect={() => setMode("recipe")}
            />
            <ToolChoice
              id="workout"
              selected={mode === "workout"}
              icon={<WorkoutIcon />}
              title={t("coach.tab.workout")}
              description={t("coach.tab.workoutDesc")}
              status={
                scheduledWorkout
                  ? t("coach.tab.workoutPlanned", { minutes: routine.workoutMinutes })
                  : t("coach.tab.workoutOptional")
              }
              statusTone="accent"
              onSelect={() => setMode("workout")}
            />
          </div>
        </div>
      </section>

      <div
        role="tabpanel"
        id={`coach-${mode}-panel`}
        aria-labelledby={`coach-${mode}-tab`}
        tabIndex={0}
        className="min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        {mode === "recipe" ? (
          <RecipeRecommendationPanel
            profileId={profile.id}
            day={selectedDay}
            remainingCalories={safeRemainingCalories}
            onOpenSettings={onOpenSettings}
          />
        ) : (
          <WorkoutRecommendationPanel profile={profile} day={selectedDay} onOpenSettings={onOpenSettings} />
        )}
      </div>
    </div>
  );
}
