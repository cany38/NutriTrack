"use client";

import { useMemo, useState, type FormEvent } from "react";
import { activityPlanForLevel, isScheduledWorkoutDay } from "@/lib/activity";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, type GeminiModel } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
import type { ActivityPlan, Profile } from "@/lib/storage";
import {
  upsertProfile,
  upsertWorkoutRecommendation,
  useGeminiApiKey,
  useGeminiDailyScanUsage,
  useGeminiQuotaDay,
  useWorkoutRecommendation,
} from "@/lib/storage";
import {
  DEFAULT_WORKOUT_PREFERENCES,
  WORKOUT_EQUIPMENT,
  WORKOUT_EXPERIENCE_LEVELS,
  WORKOUT_FOCUS_AREAS,
  WORKOUT_INTENSITIES,
  WORKOUT_LOCATIONS,
  WORKOUT_READINESS_LEVELS,
  WORKOUT_TYPES,
  sanitizeWorkoutPreferences,
  sanitizeWorkoutRecommendation,
  type WorkoutEquipment,
  type WorkoutFocusArea,
  type WorkoutPreferences,
  type WorkoutRecommendationRequest,
  type WorkoutRecommendationResponse,
} from "@/lib/workout";
import { Button, Input, Select, SparklesIcon } from "./ui";

const TYPE_LABELS: Record<(typeof WORKOUT_TYPES)[number], string> = {
  strength: "Strength",
  hypertrophy: "Muscle growth",
  conditioning: "Conditioning",
  mobility: "Mobility",
  mixed: "Mixed training",
  recovery: "Recovery",
};

const LOCATION_LABELS: Record<(typeof WORKOUT_LOCATIONS)[number], string> = {
  home: "Home",
  gym: "Gym",
  outdoors: "Outdoors",
};

const EXPERIENCE_LABELS: Record<(typeof WORKOUT_EXPERIENCE_LEVELS)[number], string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

const INTENSITY_LABELS: Record<(typeof WORKOUT_INTENSITIES)[number], string> = {
  light: "Light",
  moderate: "Moderate",
  hard: "Hard",
};

const READINESS_LABELS: Record<(typeof WORKOUT_READINESS_LEVELS)[number], string> = {
  low: "Low energy",
  normal: "Normal energy",
  high: "High energy",
};

const FOCUS_LABELS: Record<WorkoutFocusArea, string> = {
  fullBody: "Full body",
  upperBody: "Upper body",
  lowerBody: "Lower body",
  chest: "Chest",
  back: "Back",
  shoulders: "Shoulders",
  arms: "Arms",
  legs: "Legs",
  glutes: "Glutes",
  core: "Core",
  cardio: "Cardio",
  mobility: "Mobility",
};

const EQUIPMENT_LABELS: Record<WorkoutEquipment, string> = {
  bodyweight: "Bodyweight",
  mat: "Mat",
  dumbbells: "Dumbbells",
  resistanceBands: "Resistance bands",
  pullUpBar: "Pull up bar",
  bench: "Bench",
  kettlebell: "Kettlebell",
  barbell: "Barbell",
  squatRack: "Squat rack",
  cableMachine: "Cable machine",
  weightMachines: "Weight machines",
  treadmill: "Treadmill",
  stationaryBike: "Stationary bike",
  jumpRope: "Jump rope",
};

const PHASE_LABELS = {
  warmup: "Warm up",
  main: "Main work",
  accessory: "Accessory work",
  finisher: "Finisher",
  cooldown: "Cool down",
} as const;

function formatDay(day: string): string {
  return new Date(`${day}T12:00:00.000Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatGeneratedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Saved for this day";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function initialPreferences(profile: Profile, saved: WorkoutPreferences | undefined): WorkoutPreferences {
  if (saved) return saved;
  if (profile.workoutPreferences) return profile.workoutPreferences;
  const routine = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);
  return {
    ...DEFAULT_WORKOUT_PREFERENCES,
    durationMinutes: routine.workoutMinutes,
    intensity: routine.workoutIntensity,
  };
}

function selectionButton(selected: boolean): string {
  return selected
    ? "border-accent/45 bg-accent/15 text-accent"
    : "border-border bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary";
}

export function buildWorkoutRecommendationBody(input: {
  profile: Profile;
  day: string;
  preferences: WorkoutPreferences;
  scheduledWorkout: boolean;
  routine: ActivityPlan;
  excludedModels: GeminiModel[];
}): WorkoutRecommendationRequest {
  return {
    action: "recommend",
    day: input.day,
    profile: {
      ageYears: input.profile.metrics.ageYears,
      sex: input.profile.metrics.sex,
      weightKg: input.profile.metrics.weightKg,
      heightCm: input.profile.metrics.heightCm,
      bodyFatPercent: input.profile.metrics.bodyFatPercent,
      goal: input.profile.goal ?? "maintain",
      activityLevel: input.profile.metrics.activityLevel,
      routine: {
        scheduledForDay: input.scheduledWorkout,
        usualMinutes: input.routine.workoutMinutes,
        usualIntensity: input.routine.workoutIntensity,
      },
    },
    preferences: input.preferences,
    excludedModels: input.excludedModels,
  };
}

function TextAreaField({
  id,
  label,
  hint,
  value,
  maxLength,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  maxLength: number;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-xs font-medium text-text-secondary">{label}</label>
        <span className="font-mono text-[10px] text-text-quaternary">{value.length} of {maxLength}</span>
      </div>
      <textarea
        id={id}
        value={value}
        maxLength={maxLength}
        rows={3}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full resize-y rounded-[var(--radius-sm)] border border-border bg-surface-raised px-3 py-2.5 text-sm leading-relaxed text-text-primary outline-none transition-colors placeholder:text-text-quaternary hover:border-border-strong focus:border-accent focus:ring-1 focus:ring-accent"
      />
      <p className="text-[10px] leading-relaxed text-text-tertiary">{hint}</p>
    </div>
  );
}

export default function WorkoutRecommendationPanel({
  profile,
  day,
  onOpenSettings,
}: {
  profile: Profile;
  day: string;
  onOpenSettings: () => void;
}) {
  const savedWorkout = useWorkoutRecommendation(profile.id, day);
  const apiKey = useGeminiApiKey(profile.id);
  const quotaDay = useGeminiQuotaDay();
  const quotaUsage = useGeminiDailyScanUsage(profile.id, quotaDay);
  const excludedModels = useMemo(
    () => GEMINI_MODELS.filter((model) => quotaUsage.counts[model] >= DAILY_MODEL_SCAN_LIMIT),
    [quotaUsage],
  );
  const hasRequestAllowance = excludedModels.length < GEMINI_MODELS.length;
  const routine = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);
  const scheduledWorkout = isScheduledWorkoutDay(day, routine);
  const scope = `${profile.id}:${day}`;
  const preferenceScope = `${scope}:${savedWorkout?.generatedAt ?? "new"}`;
  const storedPreferences = initialPreferences(profile, savedWorkout?.preferences);
  const [draft, setDraft] = useState<{ scope: string; value: WorkoutPreferences }>(() => ({
    scope: preferenceScope,
    value: storedPreferences,
  }));
  const [generatingScope, setGeneratingScope] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ scope: string; error: string | null; message: string | null }>({
    scope,
    error: null,
    message: null,
  });
  const preferences = draft.scope === preferenceScope ? draft.value : storedPreferences;
  const isGenerating = generatingScope === scope;
  const error = feedback.scope === scope ? feedback.error : null;
  const message = feedback.scope === scope ? feedback.message : null;

  const recommendation = savedWorkout?.recommendation ?? null;
  const preferencesChanged = JSON.stringify(preferences) !== JSON.stringify(profile.workoutPreferences ?? initialPreferences(profile, undefined));

  function replacePreferences(value: WorkoutPreferences) {
    setDraft({ scope: preferenceScope, value });
  }

  function showError(value: string | null) {
    setFeedback({ scope, error: value, message: null });
  }

  function showMessage(value: string | null) {
    setFeedback({ scope, error: null, message: value });
  }

  function clearFeedback() {
    setFeedback({ scope, error: null, message: null });
  }

  function updatePreferences(values: Partial<WorkoutPreferences>) {
    setDraft((current) => ({
      scope: preferenceScope,
      value: { ...(current.scope === preferenceScope ? current.value : storedPreferences), ...values },
    }));
    clearFeedback();
  }

  function toggleFocus(value: WorkoutFocusArea) {
    const selected = preferences.focusAreas.includes(value);
    if (selected && preferences.focusAreas.length === 1) {
      showError("Choose at least one focus area.");
      return;
    }
    if (!selected && preferences.focusAreas.length >= 6) {
      showError("Choose up to six focus areas.");
      return;
    }
    updatePreferences({
      focusAreas: selected
        ? preferences.focusAreas.filter((item) => item !== value)
        : [...preferences.focusAreas, value],
    });
  }

  function toggleEquipment(value: WorkoutEquipment) {
    const selected = preferences.equipment.includes(value);
    if (selected && preferences.equipment.length === 1) {
      showError("Choose at least one equipment option.");
      return;
    }
    updatePreferences({
      equipment: selected
        ? preferences.equipment.filter((item) => item !== value)
        : [...preferences.equipment, value],
    });
  }

  function validatedPreferences(): WorkoutPreferences | null {
    const sanitized = sanitizeWorkoutPreferences(preferences);
    if (!sanitized) {
      showError("Check the session choices before continuing.");
      return null;
    }
    return sanitized;
  }

  function savePreferences() {
    const sanitized = validatedPreferences();
    if (!sanitized) return;
    try {
      upsertProfile({ ...profile, workoutPreferences: sanitized });
      replacePreferences(sanitized);
      showMessage("Workout preferences saved to this profile.");
    } catch {
      showError("Workout preferences could not be saved locally.");
    }
  }

  async function generateWorkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sanitized = validatedPreferences();
    if (!sanitized) return;
    if (!apiKey) {
      showError("Add a Gemini API key in settings before creating a workout.");
      return;
    }
    if (!hasRequestAllowance) {
      showError("The Gemini request allowance is used for today. Try again after the daily reset.");
      return;
    }

    setGeneratingScope(scope);
    clearFeedback();

    try {
      const response = await fetch("/api/workout", {
        method: "POST",
        ...buildGeminiRequest(apiKey, buildWorkoutRecommendationBody({
          profile,
          day,
          preferences: sanitized,
          scheduledWorkout,
          routine,
          excludedModels,
        })),
      });
      const data = (await response.json()) as WorkoutRecommendationResponse & { error?: string };
      recordGeminiResponseUsage(profile.id, quotaDay, data);

      if (!response.ok) {
        const message = data.error || "Gemini could not create this workout.";
        showError(message);
        notifyGeminiResult({ kind: "workout", ok: false, detail: message });
        return;
      }

      const cleanRecommendation = sanitizeWorkoutRecommendation(data, sanitized.equipment);
      if (!cleanRecommendation) {
        const message = "Gemini returned an incomplete workout. Try generating it again.";
        showError(message);
        notifyGeminiResult({ kind: "workout", ok: false, detail: message });
        return;
      }

      upsertProfile({ ...profile, workoutPreferences: sanitized });
      upsertWorkoutRecommendation({
        profileId: profile.id,
        day,
        generatedAt: new Date().toISOString(),
        preferences: sanitized,
        recommendation: cleanRecommendation,
        usedModel: data.usedModel,
      });
      replacePreferences(sanitized);
      showMessage("Your workout is ready and saved for this day.");
      notifyGeminiResult({
        kind: "workout",
        ok: true,
        detail: `${cleanRecommendation.title}, ${cleanRecommendation.totalMinutes} min`,
      });
    } catch {
      const message = "A network or local storage error stopped workout creation. Try again.";
      showError(message);
      notifyGeminiResult({ kind: "workout", ok: false, detail: message });
    } finally {
      setGeneratingScope((current) => current === scope ? null : current);
    }
  }

  return (
    <section
      data-testid="workout-recommendation-panel"
      aria-labelledby="workout-recommendation-title"
      aria-busy={isGenerating}
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface"
    >
      <header className="border-b border-border bg-surface-raised/25 px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">Workout builder</p>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${scheduledWorkout ? "border-success/20 bg-success/10 text-success" : "border-border bg-surface-raised text-text-tertiary"}`}>
                {scheduledWorkout ? "Planned workout" : "Recovery day"}
              </span>
            </div>
            <h2 id="workout-recommendation-title" className="mt-2 text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              Build a session for {formatDay(day)}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-text-tertiary">
              Choose the setting, equipment, focus, and current energy. Gemini will create a structured session with exact work, rest, technique cues, and alternatives.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-accent/20 bg-accent/8 px-3 py-2.5 text-accent">
            <SparklesIcon className="h-4 w-4" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em]">Session baseline</p>
              <p className="mt-0.5 font-mono text-xs text-text-primary">{routine.workoutMinutes} min, {INTENSITY_LABELS[routine.workoutIntensity]}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="grid items-start gap-5 p-5 sm:p-6 xl:grid-cols-[0.82fr_1.18fr]">
        <form onSubmit={generateWorkout} className="space-y-5 rounded-[var(--radius-md)] border border-border bg-surface/75 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Personalize this session</h3>
              <p className="mt-1 text-[10px] leading-relaxed text-text-tertiary">These choices and generated workouts are saved only to the active local profile.</p>
            </div>
            {preferencesChanged && (
              <span className="rounded-full border border-warning/20 bg-warning/8 px-2.5 py-1 text-[10px] font-semibold text-warning">Different from profile defaults</span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Training type"
              name="workoutTrainingType"
              value={preferences.trainingType}
              onChange={(event) => updatePreferences({ trainingType: event.target.value as WorkoutPreferences["trainingType"] })}
            >
              {WORKOUT_TYPES.map((value) => <option key={value} value={value}>{TYPE_LABELS[value]}</option>)}
            </Select>
            <Select
              label="Location"
              name="workoutLocation"
              value={preferences.location}
              onChange={(event) => updatePreferences({ location: event.target.value as WorkoutPreferences["location"] })}
            >
              {WORKOUT_LOCATIONS.map((value) => <option key={value} value={value}>{LOCATION_LABELS[value]}</option>)}
            </Select>
            <Select
              label="Experience"
              name="workoutExperience"
              value={preferences.experience}
              onChange={(event) => updatePreferences({ experience: event.target.value as WorkoutPreferences["experience"] })}
            >
              {WORKOUT_EXPERIENCE_LEVELS.map((value) => <option key={value} value={value}>{EXPERIENCE_LABELS[value]}</option>)}
            </Select>
            <Input
              label="Session length"
              name="workoutDuration"
              type="number"
              min={10}
              max={120}
              step={5}
              value={preferences.durationMinutes}
              suffix="min"
              onChange={(event) => updatePreferences({ durationMinutes: Number(event.target.value) })}
            />
            <Select
              label="Intensity"
              name="workoutIntensity"
              value={preferences.intensity}
              onChange={(event) => updatePreferences({ intensity: event.target.value as WorkoutPreferences["intensity"] })}
            >
              {WORKOUT_INTENSITIES.map((value) => <option key={value} value={value}>{INTENSITY_LABELS[value]}</option>)}
            </Select>
            <Select
              label="Energy today"
              name="workoutReadiness"
              value={preferences.readiness}
              onChange={(event) => updatePreferences({ readiness: event.target.value as WorkoutPreferences["readiness"] })}
            >
              {WORKOUT_READINESS_LEVELS.map((value) => <option key={value} value={value}>{READINESS_LABELS[value]}</option>)}
            </Select>
          </div>

          <fieldset>
            <legend className="text-xs font-medium text-text-secondary">Focus areas</legend>
            <p className="mt-1 text-[10px] text-text-tertiary">Choose one or more areas for this session.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {WORKOUT_FOCUS_AREAS.map((value) => {
                const selected = preferences.focusAreas.includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleFocus(value)}
                    className={`min-h-10 rounded-[var(--radius-sm)] border px-3 py-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${selectionButton(selected)}`}
                  >
                    {FOCUS_LABELS[value]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-xs font-medium text-text-secondary">Available equipment</legend>
            <p className="mt-1 text-[10px] text-text-tertiary">Gemini may use only the selected equipment.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {WORKOUT_EQUIPMENT.map((value) => {
                const selected = preferences.equipment.includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleEquipment(value)}
                    className={`min-h-10 rounded-[var(--radius-sm)] border px-3 py-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${selectionButton(selected)}`}
                  >
                    {EQUIPMENT_LABELS[value]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-4 border-t border-border pt-5">
            <TextAreaField
              id="workoutLimitations"
              label="Limitations or sensitive areas"
              hint="Gemini will choose conservative movements. This does not replace medical advice."
              value={preferences.limitations ?? ""}
              maxLength={400}
              placeholder="For example, avoid deep knee flexion"
              onChange={(value) => updatePreferences({ limitations: value || undefined })}
            />
            <TextAreaField
              id="workoutAvoidExercises"
              label="Exercises to avoid"
              hint="List movements you do not want in this session."
              value={preferences.avoidExercises ?? ""}
              maxLength={250}
              placeholder="For example, burpees or overhead pressing"
              onChange={(value) => updatePreferences({ avoidExercises: value || undefined })}
            />
            <TextAreaField
              id="workoutNotes"
              label="Extra session notes"
              hint="Add preferences such as pace, variety, or a muscle group priority."
              value={preferences.notes ?? ""}
              maxLength={400}
              placeholder="For example, keep the session quiet for an apartment"
              onChange={(value) => updatePreferences({ notes: value || undefined })}
            />
          </div>

          {!apiKey && (
            <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-4" role="status">
              <p className="text-xs font-semibold text-warning">Gemini key needed</p>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">Add the key for this profile before creating a workout.</p>
              <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={onOpenSettings}>Open settings</Button>
            </div>
          )}

          {!hasRequestAllowance && (
            <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-4" role="status">
              <p className="text-xs font-semibold text-warning">Daily Gemini allowance used</p>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">Workout creation becomes available again after the daily reset.</p>
            </div>
          )}

          <p className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/45 p-3 text-[10px] leading-relaxed text-text-tertiary">
            To create the session, your age, sex, body measurements, activity level, routine, and selected preferences are sent to Gemini. The result is guidance, not medical advice.
          </p>

          {error && <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/25 bg-danger-bg p-3 text-xs leading-relaxed text-danger">{error}</p>}
          {message && <p role="status" aria-live="polite" className="rounded-[var(--radius-sm)] border border-success/25 bg-success/8 p-3 text-xs leading-relaxed text-success">{message}</p>}

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" size="lg" className="flex-1" disabled={!apiKey || !hasRequestAllowance || isGenerating}>
              <SparklesIcon className={`h-4 w-4 ${isGenerating ? "animate-pulse" : ""}`} />
              {isGenerating ? "Creating your workout" : recommendation ? "Create a new version" : scheduledWorkout ? "Create today's workout" : "Create an optional session"}
            </Button>
            <Button type="button" size="lg" variant="secondary" disabled={isGenerating || !preferencesChanged} onClick={savePreferences}>
              Save preferences
            </Button>
          </div>
          {isGenerating && <p role="status" aria-live="polite" className="text-center text-[11px] text-text-tertiary">Gemini is matching the session to your choices.</p>}
        </form>

        <div className="min-w-0">
          {recommendation && savedWorkout ? (
            <article data-testid="workout-result" className="space-y-5" aria-labelledby="generated-workout-title">
              <div className="rounded-[var(--radius-md)] border border-accent/25 bg-accent/8 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-2xl">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">Saved workout</p>
                    <h3 id="generated-workout-title" className="mt-1 text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{recommendation.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-text-secondary">{recommendation.summary}</p>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-accent/20 bg-surface/70 px-3 py-2 text-right">
                    <p className="font-mono text-lg font-semibold text-accent">{recommendation.totalMinutes} min</p>
                    <p className="text-[10px] text-text-tertiary">{INTENSITY_LABELS[recommendation.intensity]} intensity</p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">Session goal</p>
                    <p className="mt-1 text-xs leading-relaxed text-text-primary">{recommendation.sessionGoal}</p>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">Focus</p>
                    <p className="mt-1 text-xs leading-relaxed text-text-primary">{recommendation.focusAreas.join(", ")}</p>
                  </div>
                </div>
                <p className="mt-3 text-[10px] text-text-tertiary">Generated {formatGeneratedAt(savedWorkout.generatedAt)}{savedWorkout.usedModel ? ` with ${savedWorkout.usedModel}` : ""}</p>
              </div>

              <div className="space-y-4">
                {recommendation.sections.map((section, sectionIndex) => {
                  const sectionId = `workout-section-${profile.id}-${day}-${sectionIndex}`;
                  return (
                    <section key={`${section.phase}-${sectionIndex}`} aria-labelledby={sectionId} className="overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface/80">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-surface-raised/55 px-4 py-3.5">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">{PHASE_LABELS[section.phase]}</p>
                          <h4 id={sectionId} className="mt-0.5 text-sm font-semibold text-text-primary">{section.title}</h4>
                          <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">{section.purpose}</p>
                        </div>
                        <span className="rounded-full border border-border bg-surface px-2.5 py-1 font-mono text-[10px] text-text-secondary">{section.estimatedMinutes} min</span>
                      </div>
                      <ol className="divide-y divide-border">
                        {section.exercises.map((exercise, exerciseIndex) => (
                          <li key={`${exercise.name}-${exerciseIndex}`} className="p-4">
                            <div className="flex items-start gap-3">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-accent/20 bg-accent/10 font-mono text-xs font-semibold text-accent">{exerciseIndex + 1}</span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div>
                                    <h5 className="text-sm font-semibold text-text-primary">{exercise.name}</h5>
                                    <p className="mt-1 text-xs text-text-secondary">{exercise.sets} sets, {exercise.prescription}</p>
                                    <p className="mt-1 text-[11px] font-medium text-accent">Effort: {exercise.effort}</p>
                                  </div>
                                  <div className="text-right font-mono text-[10px] text-text-tertiary">
                                    <p>{exercise.restSeconds} sec rest</p>
                                    <p className="mt-0.5">Tempo {exercise.tempo}</p>
                                  </div>
                                </div>
                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                  {exercise.targetAreas.map((area) => <span key={area} className="rounded-full border border-success/15 bg-success/8 px-2 py-0.5 text-[10px] text-success">{area}</span>)}
                                  {exercise.equipment.map((item) => <span key={item} className="rounded-full border border-border bg-surface-raised px-2 py-0.5 text-[10px] text-text-tertiary">{EQUIPMENT_LABELS[item]}</span>)}
                                </div>
                                <ul className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-text-secondary">
                                  {exercise.cues.map((cue) => <li key={cue} className="flex gap-2"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" /><span>{cue}</span></li>)}
                                </ul>
                                {exercise.alternatives.length > 0 && (
                                  <div className="mt-3 rounded-[var(--radius-sm)] border border-border bg-surface-raised/45 p-3">
                                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">Alternatives</p>
                                    <ul className="mt-2 space-y-2">
                                      {exercise.alternatives.map((alternative) => (
                                        <li key={alternative.name} className="text-[11px] leading-relaxed text-text-secondary">
                                          <span className="font-semibold text-text-primary">{alternative.name}.</span> {alternative.reason}
                                          {alternative.equipment.length > 0 && <span className="mt-0.5 block text-[10px] text-text-tertiary">Uses {alternative.equipment.map((item) => EQUIPMENT_LABELS[item]).join(", ")}</span>}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>
                  );
                })}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <section className="rounded-[var(--radius-md)] border border-success/20 bg-success/8 p-4" aria-labelledby="workout-progression-title">
                  <h4 id="workout-progression-title" className="text-xs font-semibold text-success">Progression tip</h4>
                  <p className="mt-2 text-[11px] leading-relaxed text-text-secondary">{recommendation.progressionTip}</p>
                </section>
                <section className="rounded-[var(--radius-md)] border border-warning/20 bg-warning/8 p-4" aria-labelledby="workout-safety-title">
                  <h4 id="workout-safety-title" className="text-xs font-semibold text-warning">Safety notes</h4>
                  <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-text-secondary">
                    {recommendation.safetyNotes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                </section>
              </div>
            </article>
          ) : (
            <div className="flex min-h-[28rem] flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border-strong bg-surface/45 p-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-md)] border border-accent/20 bg-accent/10 text-accent"><SparklesIcon className="h-5 w-5" /></span>
              <h3 className="mt-4 text-base font-semibold text-text-primary">Your structured workout will appear here</h3>
              <p className="mt-2 max-w-sm text-xs leading-relaxed text-text-tertiary">
                The result includes warm up work, exact exercises, sets, repetitions, rest, technique cues, alternatives, cool down work, and safety notes.
              </p>
              <div className="mt-5 grid w-full max-w-md grid-cols-3 gap-2 text-center">
                <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3"><p className="font-mono text-sm font-semibold text-accent">{preferences.durationMinutes}</p><p className="mt-1 text-[10px] text-text-tertiary">Minutes</p></div>
                <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3"><p className="text-sm font-semibold text-accent">{LOCATION_LABELS[preferences.location]}</p><p className="mt-1 text-[10px] text-text-tertiary">Location</p></div>
                <div className="rounded-[var(--radius-sm)] border border-border bg-surface p-3"><p className="font-mono text-sm font-semibold text-accent">{preferences.equipment.length}</p><p className="mt-1 text-[10px] text-text-tertiary">Equipment choices</p></div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
