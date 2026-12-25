"use client";

import { useMemo, useState, type FormEvent } from "react";
import { activityPlanForLevel, isScheduledWorkoutDay } from "@/lib/activity";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, type GeminiModel } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
import type { ActivityPlan, Profile } from "@/lib/storage";
import { useI18n, type MessageKey } from "@/lib/i18n";
import {
  deleteWorkoutRecommendation,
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
  type WorkoutPhase,
  type WorkoutPreferences,
  type WorkoutRecommendationRequest,
  type WorkoutRecommendationResponse,
} from "@/lib/workout";
import { Button, Card, ConfirmDialog, Input, Select, SparklesIcon, TrashIcon } from "./ui";

const TYPE_KEYS: Record<(typeof WORKOUT_TYPES)[number], MessageKey> = {
  strength: "workout.type.strength",
  hypertrophy: "workout.type.hypertrophy",
  conditioning: "workout.type.conditioning",
  mobility: "workout.type.mobility",
  mixed: "workout.type.mixed",
  recovery: "workout.type.recovery",
};

const LOCATION_KEYS: Record<(typeof WORKOUT_LOCATIONS)[number], MessageKey> = {
  home: "workout.location.home",
  gym: "workout.location.gym",
  outdoors: "workout.location.outdoors",
};

const EXPERIENCE_KEYS: Record<(typeof WORKOUT_EXPERIENCE_LEVELS)[number], MessageKey> = {
  beginner: "workout.experience.beginner",
  intermediate: "workout.experience.intermediate",
  advanced: "workout.experience.advanced",
};

const INTENSITY_KEYS: Record<(typeof WORKOUT_INTENSITIES)[number], MessageKey> = {
  light: "workout.intensity.light",
  moderate: "workout.intensity.moderate",
  hard: "workout.intensity.hard",
};

const READINESS_KEYS: Record<(typeof WORKOUT_READINESS_LEVELS)[number], MessageKey> = {
  low: "workout.readiness.low",
  normal: "workout.readiness.normal",
  high: "workout.readiness.high",
};

const FOCUS_KEYS: Record<WorkoutFocusArea, MessageKey> = {
  fullBody: "workout.focus.fullBody",
  upperBody: "workout.focus.upperBody",
  lowerBody: "workout.focus.lowerBody",
  chest: "workout.focus.chest",
  back: "workout.focus.back",
  shoulders: "workout.focus.shoulders",
  arms: "workout.focus.arms",
  legs: "workout.focus.legs",
  glutes: "workout.focus.glutes",
  core: "workout.focus.core",
  cardio: "workout.focus.cardio",
  mobility: "workout.focus.mobility",
};

const EQUIPMENT_KEYS: Record<WorkoutEquipment, MessageKey> = {
  bodyweight: "workout.equipment.bodyweight",
  mat: "workout.equipment.mat",
  dumbbells: "workout.equipment.dumbbells",
  resistanceBands: "workout.equipment.resistanceBands",
  pullUpBar: "workout.equipment.pullUpBar",
  bench: "workout.equipment.bench",
  kettlebell: "workout.equipment.kettlebell",
  barbell: "workout.equipment.barbell",
  squatRack: "workout.equipment.squatRack",
  cableMachine: "workout.equipment.cableMachine",
  weightMachines: "workout.equipment.weightMachines",
  treadmill: "workout.equipment.treadmill",
  stationaryBike: "workout.equipment.stationaryBike",
  jumpRope: "workout.equipment.jumpRope",
};

const PHASE_KEYS: Record<WorkoutPhase, MessageKey> = {
  warmup: "workout.phase.warmup",
  main: "workout.phase.main",
  accessory: "workout.phase.accessory",
  finisher: "workout.phase.finisher",
  cooldown: "workout.phase.cooldown",
};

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
    ? "border-accent/45 bg-accent/15 text-accent font-semibold"
    : "border-border bg-surface-raised text-text-secondary hover:border-border-strong hover:text-text-primary";
}

export function buildWorkoutRecommendationBody(input: {
  profile: Profile;
  day: string;
  preferences: WorkoutPreferences;
  scheduledWorkout: boolean;
  routine: ActivityPlan;
  excludedModels: GeminiModel[];
  language?: "en" | "tr";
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
    ...(input.language ? { language: input.language } : {}),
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
        <span className="font-mono text-xs tabular-nums text-text-quaternary">{value.length} / {maxLength}</span>
      </div>
      <textarea
        id={id}
        value={value}
        maxLength={maxLength}
        rows={3}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full resize-y rounded-[var(--radius-md)] border border-border bg-surface-raised px-3.5 py-3 text-sm leading-relaxed text-text-primary outline-none transition-colors placeholder:text-text-quaternary hover:border-border-strong focus:border-accent focus:ring-1 focus:ring-accent"
      />
      <p className="text-xs text-text-tertiary">{hint}</p>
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
  const { t, message: translateMessage, dateTime, language } = useI18n();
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
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ scope: string; error: string | null; message: string | null }>({
    scope,
    error: null,
    message: null,
  });
  const preferences = draft.scope === preferenceScope ? draft.value : storedPreferences;
  const isGenerating = generatingScope === scope;
  const error = feedback.scope === scope ? feedback.error : null;
  const feedbackMessage = feedback.scope === scope ? feedback.message : null;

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
      showError(t("workout.error.focus"));
      return;
    }
    if (!selected && preferences.focusAreas.length >= 4) {
      showError(t("workout.error.focus"));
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
      showError(t("workout.error.equipment"));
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
      showError(t("workout.error.failed"));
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
      showMessage(t("workout.success.ready"));
    } catch {
      showError(t("workout.error.network"));
    }
  }

  function handleDeleteWorkout() {
    try {
      deleteWorkoutRecommendation(profile.id, day);
      setDeleteConfirmOpen(false);
      showMessage(t("workout.success.deleted"));
    } catch {
      setDeleteConfirmOpen(false);
      showError(t("workout.error.delete"));
    }
  }

  async function generateWorkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sanitized = validatedPreferences();
    if (!sanitized) return;
    if (!apiKey) {
      showError(t("workout.error.key"));
      return;
    }
    if (!hasRequestAllowance) {
      showError(t("workout.error.allowance"));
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
          language,
        })),
      });
      const data = (await response.json()) as WorkoutRecommendationResponse & { error?: string };
      recordGeminiResponseUsage(profile.id, quotaDay, data);

      if (!response.ok) {
        const messageText = data.error ? translateMessage(data.error) : t("workout.error.failed");
        showError(messageText);
        notifyGeminiResult({ kind: "workout", ok: false, detail: messageText });
        return;
      }

      const cleanRecommendation = sanitizeWorkoutRecommendation(data, sanitized.equipment);
      if (!cleanRecommendation) {
        const messageText = t("workout.error.failed");
        showError(messageText);
        notifyGeminiResult({ kind: "workout", ok: false, detail: messageText });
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
      showMessage(t("workout.success.ready"));
      notifyGeminiResult({
        kind: "workout",
        ok: true,
        detail: `${cleanRecommendation.title}, ${cleanRecommendation.totalMinutes} min`,
      });
    } catch {
      const messageText = t("workout.error.network");
      showError(messageText);
      notifyGeminiResult({ kind: "workout", ok: false, detail: messageText });
    } finally {
      setGeneratingScope((current) => current === scope ? null : current);
    }
  }

  return (
    <section
      data-testid="workout-recommendation-panel"
      aria-labelledby="workout-recommendation-title"
      aria-busy={isGenerating}
      className="space-y-4"
    >
      {/* Header card */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="workout-recommendation-title"
              className="text-lg font-bold text-text-primary"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {t("workout.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-text-tertiary">
              {t("workout.subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-accent/25 bg-accent/10 px-3.5 py-2.5 text-accent">
            <SparklesIcon className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-text-primary">
                {scheduledWorkout ? t("workout.routineScheduled") : t("workout.routineRecovery")}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-text-secondary">
                {t("workout.routineHabitual", { minutes: routine.workoutMinutes })}, {t(INTENSITY_KEYS[routine.workoutIntensity])}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Builder form */}
      <form onSubmit={generateWorkout} className="space-y-4 rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="grid grid-cols-2 gap-3">
          <Select
            label={t("workout.field.type")}
            name="workoutTrainingType"
            value={preferences.trainingType}
            onChange={(event) => updatePreferences({ trainingType: event.target.value as WorkoutPreferences["trainingType"] })}
          >
            {WORKOUT_TYPES.map((value) => <option key={value} value={value}>{t(TYPE_KEYS[value])}</option>)}
          </Select>

          <Select
            label={t("workout.field.location")}
            name="workoutLocation"
            value={preferences.location}
            onChange={(event) => updatePreferences({ location: event.target.value as WorkoutPreferences["location"] })}
          >
            {WORKOUT_LOCATIONS.map((value) => <option key={value} value={value}>{t(LOCATION_KEYS[value])}</option>)}
          </Select>

          <Select
            label={t("workout.field.experience")}
            name="workoutExperience"
            value={preferences.experience}
            onChange={(event) => updatePreferences({ experience: event.target.value as WorkoutPreferences["experience"] })}
          >
            {WORKOUT_EXPERIENCE_LEVELS.map((value) => <option key={value} value={value}>{t(EXPERIENCE_KEYS[value])}</option>)}
          </Select>

          <Input
            label={t("workout.field.duration")}
            name="workoutDuration"
            type="number"
            min={10}
            max={180}
            step={5}
            value={preferences.durationMinutes}
            suffix="min"
            onChange={(event) => updatePreferences({ durationMinutes: Number(event.target.value) })}
          />

          <Select
            label={t("workout.field.intensity")}
            name="workoutIntensity"
            value={preferences.intensity}
            onChange={(event) => updatePreferences({ intensity: event.target.value as WorkoutPreferences["intensity"] })}
          >
            {WORKOUT_INTENSITIES.map((value) => <option key={value} value={value}>{t(INTENSITY_KEYS[value])}</option>)}
          </Select>

          <Select
            label={t("workout.field.readiness")}
            name="workoutReadiness"
            value={preferences.readiness}
            onChange={(event) => updatePreferences({ readiness: event.target.value as WorkoutPreferences["readiness"] })}
          >
            {WORKOUT_READINESS_LEVELS.map((value) => <option key={value} value={value}>{t(READINESS_KEYS[value])}</option>)}
          </Select>
        </div>

        {/* Focus areas: chip buttons at least 44px */}
        <fieldset className="border-t border-border pt-4">
          <legend className="text-xs font-semibold text-text-secondary">{t("workout.field.focus")}</legend>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {WORKOUT_FOCUS_AREAS.map((value) => {
              const selected = preferences.focusAreas.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleFocus(value)}
                  className={`flex min-h-11 items-center justify-center rounded-full border px-4 py-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-accent ${selectionButton(selected)}`}
                >
                  {t(FOCUS_KEYS[value])}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Available equipment: chip buttons at least 44px */}
        <fieldset className="border-t border-border pt-4">
          <legend className="text-xs font-semibold text-text-secondary">{t("workout.field.equipment")}</legend>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {WORKOUT_EQUIPMENT.map((value) => {
              const selected = preferences.equipment.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleEquipment(value)}
                  className={`flex min-h-11 items-center justify-center rounded-full border px-4 py-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-accent ${selectionButton(selected)}`}
                >
                  {t(EQUIPMENT_KEYS[value])}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-3.5 border-t border-border pt-4">
          <TextAreaField
            id="workoutLimitations"
            label={t("workout.field.limitations")}
            hint={t("workout.field.limitationsHint")}
            value={preferences.limitations ?? ""}
            maxLength={400}
            placeholder={t("workout.field.limitationsPlaceholder")}
            onChange={(value) => updatePreferences({ limitations: value || undefined })}
          />
          <TextAreaField
            id="workoutAvoidExercises"
            label={t("workout.field.avoid")}
            hint={t("workout.field.avoidHint")}
            value={preferences.avoidExercises ?? ""}
            maxLength={250}
            placeholder={t("workout.field.avoidPlaceholder")}
            onChange={(value) => updatePreferences({ avoidExercises: value || undefined })}
          />
          <TextAreaField
            id="workoutNotes"
            label={t("workout.field.notes")}
            hint={t("workout.field.notesHint")}
            value={preferences.notes ?? ""}
            maxLength={400}
            placeholder={t("workout.field.notesPlaceholder")}
            onChange={(value) => updatePreferences({ notes: value || undefined })}
          />
        </div>

        {!apiKey && (
          <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-3.5" role="status">
            <p className="text-xs font-semibold text-warning">{t("workout.keyNeeded.title")}</p>
            <p className="mt-0.5 text-xs text-text-secondary">{t("workout.keyNeeded.desc")}</p>
            <Button type="button" size="sm" variant="secondary" className="mt-2.5 rounded-full" onClick={onOpenSettings}>
              {t("workout.openSettings")}
            </Button>
          </div>
        )}

        {!hasRequestAllowance && (
          <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-3.5" role="status">
            <p className="text-xs font-semibold text-warning">{t("workout.allowanceUsed.title")}</p>
            <p className="mt-0.5 text-xs text-text-secondary">{t("workout.allowanceUsed.desc")}</p>
          </div>
        )}

        <p className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 text-xs leading-relaxed text-text-tertiary">
          {t("workout.privacyNote")}
        </p>

        {error && (
          <p role="alert" className="rounded-[var(--radius-md)] border border-danger/25 bg-danger-bg p-3 text-xs leading-relaxed text-danger">
            {error}
          </p>
        )}
        {feedbackMessage && (
          <p role="status" aria-live="polite" className="rounded-[var(--radius-md)] border border-success/25 bg-success/10 p-3 text-xs leading-relaxed text-success">
            {feedbackMessage}
          </p>
        )}

        <div className="space-y-2 pt-1">
          <Button
            type="submit"
            size="lg"
            className="h-12 w-full rounded-full"
            disabled={!apiKey || !hasRequestAllowance || isGenerating}
          >
            <SparklesIcon className={`h-4 w-4 ${isGenerating ? "animate-pulse" : ""}`} />
            {isGenerating
              ? t("workout.btn.generating")
              : recommendation
                ? t("workout.btn.new")
                : t("workout.btn.generate")}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="h-12 w-full rounded-full"
            disabled={isGenerating || !preferencesChanged}
            onClick={savePreferences}
          >
            {t("common.save")}
          </Button>
        </div>
        {isGenerating && (
          <p role="status" aria-live="polite" className="text-center text-xs text-text-tertiary">
            {t("workout.progressText")}
          </p>
        )}
      </form>

      {/* Result or brief preview */}
      {recommendation && savedWorkout ? (
        <article data-testid="workout-result" className="space-y-4" aria-labelledby="generated-workout-title">
          <div className="rounded-[var(--radius-xl)] border border-accent/30 bg-surface p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3
                  id="generated-workout-title"
                  className="text-lg font-bold text-text-primary"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {recommendation.title}
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">{recommendation.summary}</p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-accent/25 bg-accent/10 px-3.5 py-2 text-left sm:text-right">
                <p className="font-mono text-xl font-bold tabular-nums text-accent">
                  {t("workout.totalMinutes", { minutes: recommendation.totalMinutes })}
                </p>
                <p className="text-xs text-text-tertiary">{t(INTENSITY_KEYS[recommendation.intensity])}</p>
              </div>
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
                <p className="text-xs font-semibold text-text-tertiary">{t("workout.sessionGoal")}</p>
                <p className="mt-1 text-xs leading-relaxed text-text-primary">{recommendation.sessionGoal}</p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
                <p className="text-xs font-semibold text-text-tertiary">{t("workout.field.focus")}</p>
                <p className="mt-1 text-xs leading-relaxed text-text-primary">
                  {recommendation.focusAreas.join(", ")}
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs text-text-tertiary">
              {savedWorkout.usedModel
                ? t("workout.generatedWith", {
                    date: dateTime(savedWorkout.generatedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                    model: savedWorkout.usedModel,
                  })
                : t("workout.generatedAt", {
                    date: dateTime(savedWorkout.generatedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                  })}
            </p>

            <div className="mt-4 pt-2">
              <Button
                type="button"
                size="lg"
                variant="danger"
                onClick={() => setDeleteConfirmOpen(true)}
                className="h-12 w-full rounded-full"
                aria-label="Delete this saved workout"
              >
                <TrashIcon className="h-4 w-4" />
                {t("workout.btn.delete")}
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            {recommendation.sections.map((section, sectionIndex) => {
              const sectionId = `workout-section-${profile.id}-${day}-${sectionIndex}`;
              return (
                <section key={`${section.phase}-${sectionIndex}`} aria-labelledby={sectionId} className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
                  <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                    <div>
                      <p className="text-xs font-semibold text-accent">{t(PHASE_KEYS[section.phase])}</p>
                      <h4 id={sectionId} className="mt-0.5 text-base font-semibold text-text-primary">{section.title}</h4>
                      <p className="mt-0.5 text-xs text-text-tertiary">{section.purpose}</p>
                    </div>
                    <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1 font-mono text-xs tabular-nums text-text-secondary">
                      {t("workout.totalMinutes", { minutes: section.estimatedMinutes })}
                    </span>
                  </div>
                  <ol className="mt-3 divide-y divide-border">
                    {section.exercises.map((exercise, exerciseIndex) => (
                      <li key={`${exercise.name}-${exerciseIndex}`} className="py-3.5 first:pt-0 last:pb-0">
                        <div className="flex items-start gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-xs font-bold tabular-nums text-accent">
                            {exerciseIndex + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <h5 className="text-sm font-semibold text-text-primary">{exercise.name}</h5>
                              <span className="font-mono text-xs tabular-nums text-text-tertiary">
                                {t("workout.restSeconds", { seconds: exercise.restSeconds })}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-text-secondary">
                              {exercise.sets} sets, {exercise.prescription}
                            </p>
                            <p className="mt-0.5 text-xs font-medium text-accent">
                              {exercise.effort}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {exercise.targetAreas.map((area) => (
                                <span key={area} className="rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">
                                  {area}
                                </span>
                              ))}
                              {exercise.equipment.map((item) => (
                                <span key={item} className="rounded-full border border-border bg-surface-raised px-2 py-0.5 text-xs text-text-tertiary">
                                  {t(EQUIPMENT_KEYS[item])}
                                </span>
                              ))}
                            </div>
                            <ul className="mt-2.5 space-y-1 text-xs leading-relaxed text-text-secondary">
                              {exercise.cues.map((cue) => (
                                <li key={cue} className="flex gap-2">
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                                  <span>{cue}</span>
                                </li>
                              ))}
                            </ul>
                            {exercise.alternatives.length > 0 && (
                              <div className="mt-3 rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
                                <p className="text-xs font-semibold text-text-tertiary">{t("workout.alternatives")}</p>
                                <ul className="mt-1.5 space-y-1.5">
                                  {exercise.alternatives.map((alt) => (
                                    <li key={alt.name} className="text-xs leading-relaxed text-text-secondary">
                                      <span className="font-semibold text-text-primary">{alt.name}.</span> {alt.reason}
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

          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-[var(--radius-xl)] border border-success/25 bg-surface p-5" aria-labelledby="workout-progression-title">
              <h4 id="workout-progression-title" className="text-xs font-semibold text-success">{t("workout.progressionTip")}</h4>
              <p className="mt-2 text-xs leading-relaxed text-text-secondary">{recommendation.progressionTip}</p>
            </section>
            <section className="rounded-[var(--radius-xl)] border border-warning/25 bg-surface p-5" aria-labelledby="workout-safety-title">
              <h4 id="workout-safety-title" className="text-xs font-semibold text-warning">{t("workout.safetyNotes")}</h4>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-text-secondary">
                {recommendation.safetyNotes.map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </article>
      ) : (
        <aside className="rounded-[var(--radius-xl)] border border-border bg-surface p-5" aria-label="Workout preview">
          <div>
            <h3 className="text-base font-semibold text-text-primary">{t("workout.preview.title")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">{t("workout.preview.desc")}</p>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
              <p className="font-mono text-base font-bold tabular-nums text-accent">{preferences.durationMinutes}</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("workout.field.duration")}</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
              <p className="text-sm font-semibold text-accent">{t(LOCATION_KEYS[preferences.location])}</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("workout.field.location")}</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
              <p className="font-mono text-base font-bold tabular-nums text-accent">{preferences.equipment.length}</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("workout.equipmentNeeded")}</p>
            </div>
          </div>

          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-semibold text-text-tertiary">{t("workout.preview.willReturn")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[t("workout.preview.itemStructure"), t("workout.preview.itemPrescriptions"), t("workout.preview.itemSafety")].map((label) => (
                <div key={label} className="flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1.5 text-xs text-text-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  {label}
                </div>
              ))}
            </div>
          </div>
        </aside>
      )}

      <ConfirmDialog
        open={deleteConfirmOpen && !!recommendation}
        title={t("workout.dialog.deleteTitle")}
        description={
          recommendation
            ? t("workout.dialog.deleteBody", { title: recommendation.title })
            : t("workout.dialog.deleteTitle")
        }
        confirmLabel={t("workout.dialog.deleteConfirm")}
        confirmVariant="danger"
        onConfirm={handleDeleteWorkout}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </section>
  );
}
