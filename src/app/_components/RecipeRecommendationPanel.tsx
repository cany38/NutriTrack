"use client";

import { useMemo, useState, type FormEvent } from "react";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, type GeminiModel } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
import { useI18n } from "@/lib/i18n";
import {
  sanitizeRecipeRecommendation,
  type RecipeRecommendation,
  type RecipeRecommendationRequest,
  type RecipeRecommendationResponse,
} from "@/lib/recipe";
import {
  addEntry,
  createId,
  deleteRecipeRecommendation,
  upsertRecipeRecommendation,
  useGeminiApiKey,
  useGeminiDailyScanUsage,
  useGeminiQuotaDay,
  useRecipeRecommendation,
  type FoodEntry,
  type MacroResult,
} from "@/lib/storage";
import { Button, Card, CheckIcon, ConfirmDialog, Input, PlusIcon, SparklesIcon, TrashIcon } from "./ui";

const BUDGET_OPTIONS = [25, 50, 75, 100] as const;

export function recipeBudgetForPercent(remainingCalories: number, percent: number): number {
  if (!Number.isFinite(remainingCalories) || remainingCalories <= 0 || !Number.isFinite(percent)) return 0;
  return Math.min(Math.floor(remainingCalories), Math.max(1, Math.round(remainingCalories * percent / 100)));
}

export function buildRecipeRecommendationBody(input: {
  day: string;
  remainingCalories: number;
  calorieBudget: number;
  description: string;
  excludedModels: GeminiModel[];
  language?: "en" | "tr";
}): RecipeRecommendationRequest {
  return {
    action: "generate",
    day: input.day,
    remainingCalories: input.remainingCalories,
    calorieBudget: input.calorieBudget,
    description: input.description.trim(),
    excludedModels: input.excludedModels,
    ...(input.language ? { language: input.language } : {}),
  };
}

/** Meal item text is capped at 120 characters; a longer value fails validation and drops the whole entry on reload. */
const MEAL_ITEM_TEXT_MAX = 120;

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max).trimEnd();
}

export function buildRecipeFoodEntry(
  recommendation: RecipeRecommendation,
  meta: { id: string; profileId: string; day: string; createdAt: string; usedModel?: string },
): FoodEntry {
  const item: MacroResult = {
    name: clip(recommendation.title, MEAL_ITEM_TEXT_MAX),
    quantity: clip(recommendation.portionNote, MEAL_ITEM_TEXT_MAX),
    calories: recommendation.totalCalories,
    proteinG: recommendation.proteinG,
    carbsG: recommendation.carbsG,
    fatG: recommendation.fatG,
    confidence: "medium",
  };
  return {
    id: meta.id,
    profileId: meta.profileId,
    createdAt: meta.createdAt,
    day: meta.day,
    mealName: recommendation.title,
    notes: recommendation.summary,
    items: [item],
    totalCalories: recommendation.totalCalories,
    totalProteinG: recommendation.proteinG,
    totalCarbsG: recommendation.carbsG,
    totalFatG: recommendation.fatG,
    modelUsed: meta.usedModel,
  };
}

function budgetButton(selected: boolean): string {
  return selected
    ? "border-accent/45 bg-accent/15 text-accent shadow-sm"
    : "border-border bg-surface-raised text-text-secondary hover:border-border-strong hover:bg-surface-overlay hover:text-text-primary";
}

export default function RecipeRecommendationPanel({
  profileId,
  day,
  remainingCalories,
  onOpenSettings,
}: {
  profileId: string;
  day: string;
  remainingCalories: number;
  onOpenSettings: () => void;
}) {
  const { t, message: translateMessage, day: formatDay, dateTime, number, language } = useI18n();
  const savedRecipe = useRecipeRecommendation(profileId, day);
  const apiKey = useGeminiApiKey(profileId);
  const quotaDay = useGeminiQuotaDay();
  const quotaUsage = useGeminiDailyScanUsage(profileId, quotaDay);
  const excludedModels = useMemo(
    () => GEMINI_MODELS.filter((model) => quotaUsage.counts[model] >= DAILY_MODEL_SCAN_LIMIT),
    [quotaUsage],
  );
  const hasRequestAllowance = excludedModels.length < GEMINI_MODELS.length;
  const safeRemainingCalories = Math.max(0, Math.floor(remainingCalories));
  const defaultBudget = savedRecipe && savedRecipe.calorieBudget <= safeRemainingCalories
    ? savedRecipe.calorieBudget
    : recipeBudgetForPercent(safeRemainingCalories, 50);
  const defaultDescription = savedRecipe?.description ?? "";
  const scope = `${profileId}:${day}:${safeRemainingCalories}:${savedRecipe?.generatedAt ?? "new"}`;
  const [draft, setDraft] = useState<{ scope: string; budget: number; description: string }>(() => ({
    scope,
    budget: defaultBudget,
    description: defaultDescription,
  }));
  const [generatingScope, setGeneratingScope] = useState<string | null>(null);
  const [loggedScope, setLoggedScope] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ scope: string; error: string | null; message: string | null }>({
    scope,
    error: null,
    message: null,
  });
  const calorieBudget = draft.scope === scope ? draft.budget : defaultBudget;
  const description = draft.scope === scope ? draft.description : defaultDescription;
  const isGenerating = generatingScope === scope;
  const isLogged = loggedScope === scope;
  const error = feedback.scope === scope ? feedback.error : null;
  const feedbackMessage = feedback.scope === scope ? feedback.message : null;
  const budgetIsValid = Number.isInteger(calorieBudget) && calorieBudget >= 1 && calorieBudget <= safeRemainingCalories;
  const budgetPercent = budgetIsValid ? Math.min(100, Math.max(1, Math.round(calorieBudget / safeRemainingCalories * 100))) : 0;
  const caloriesAfterRecipe = budgetIsValid ? safeRemainingCalories - calorieBudget : safeRemainingCalories;
  const recommendation = savedRecipe?.recommendation ?? null;

  function updateDraft(values: Partial<{ budget: number; description: string }>) {
    setDraft((current) => ({
      scope,
      budget: values.budget ?? (current.scope === scope ? current.budget : defaultBudget),
      description: values.description ?? (current.scope === scope ? current.description : defaultDescription),
    }));
    setFeedback({ scope, error: null, message: null });
  }

  async function generateRecipe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (safeRemainingCalories <= 0) {
      setFeedback({ scope, error: t("recipe.error.noCalories"), message: null });
      return;
    }
    if (!budgetIsValid) {
      setFeedback({ scope, error: t("recipe.error.budget"), message: null });
      return;
    }
    if (!description.trim()) {
      setFeedback({ scope, error: t("recipe.error.describe"), message: null });
      return;
    }
    if (!apiKey) {
      setFeedback({ scope, error: t("recipe.error.key"), message: null });
      return;
    }
    if (!hasRequestAllowance) {
      setFeedback({ scope, error: t("recipe.error.allowance"), message: null });
      return;
    }

    setGeneratingScope(scope);
    setFeedback({ scope, error: null, message: null });
    try {
      const response = await fetch("/api/recipe", {
        method: "POST",
        ...buildGeminiRequest(apiKey, buildRecipeRecommendationBody({
          day,
          remainingCalories: safeRemainingCalories,
          calorieBudget,
          description,
          excludedModels,
          language,
        })),
      });
      const data = (await response.json()) as RecipeRecommendationResponse & { error?: string };
      recordGeminiResponseUsage(profileId, quotaDay, data);
      if (!response.ok) {
        const errorText = data.error ? translateMessage(data.error) : t("recipe.error.network");
        setFeedback({ scope, error: errorText, message: null });
        notifyGeminiResult({ kind: "recipe", ok: false, detail: errorText });
        return;
      }

      const cleanRecommendation = sanitizeRecipeRecommendation(data, calorieBudget);
      if (!cleanRecommendation) {
        const errorText = t("recipe.error.limit");
        setFeedback({ scope, error: errorText, message: null });
        notifyGeminiResult({ kind: "recipe", ok: false, detail: errorText });
        return;
      }

      upsertRecipeRecommendation({
        profileId,
        day,
        generatedAt: new Date().toISOString(),
        remainingCalories: safeRemainingCalories,
        calorieBudget,
        description: description.trim(),
        recommendation: cleanRecommendation,
        usedModel: data.usedModel,
      });
      setFeedback({ scope, error: null, message: t("recipe.success.ready") });
      notifyGeminiResult({
        kind: "recipe",
        ok: true,
        detail: `${cleanRecommendation.title}, ${cleanRecommendation.totalCalories} kcal`,
      });
    } catch {
      const errorText = t("recipe.error.network");
      setFeedback({ scope, error: errorText, message: null });
      notifyGeminiResult({ kind: "recipe", ok: false, detail: errorText });
    } finally {
      setGeneratingScope((current) => current === scope ? null : current);
    }
  }

  function addRecipeToLog() {
    if (!recommendation) return;
    const entry = buildRecipeFoodEntry(recommendation, {
      id: createId(),
      profileId,
      day,
      createdAt: new Date().toISOString(),
      usedModel: savedRecipe?.usedModel,
    });
    try {
      addEntry(entry);
      setConfirmOpen(false);
      setLoggedScope(scope);
      setFeedback({ scope, error: null, message: t("recipe.success.added") });
    } catch {
      setConfirmOpen(false);
      setFeedback({ scope, error: t("recipe.error.logAdd"), message: null });
    }
  }

  function handleDeleteRecipe() {
    try {
      deleteRecipeRecommendation(profileId, day);
      setDeleteConfirmOpen(false);
      setConfirmOpen(false);
      setLoggedScope(null);
      setFeedback({ scope, error: null, message: t("recipe.success.deleted") });
    } catch {
      setDeleteConfirmOpen(false);
      setFeedback({ scope, error: t("recipe.error.delete"), message: null });
    }
  }

  if (safeRemainingCalories <= 0) {
    return (
      <section
        data-testid="recipe-recommendation-panel"
        aria-labelledby="recipe-recommendation-title"
        className="rounded-[var(--radius-xl)] border border-warning/30 bg-surface p-5"
      >
        <h2
          id="recipe-recommendation-title"
          className="text-lg font-bold text-text-primary"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {t("recipe.empty.title")}
        </h2>
        <p
          role="alert"
          className="mt-3 rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-4 text-xs leading-relaxed text-text-secondary"
        >
          {t("recipe.empty.body", { day: formatDay(day, { weekday: "short", day: "numeric", month: "short" }) })}
        </p>
        <Button type="button" size="lg" className="mt-4 h-12 w-full rounded-full" disabled>
          <SparklesIcon className="h-4 w-4" />
          {t("recipe.empty.button")}
        </Button>
      </section>
    );
  }

  return (
    <section
      data-testid="recipe-recommendation-panel"
      aria-labelledby="recipe-recommendation-title"
      aria-busy={isGenerating}
      className="space-y-4"
    >
      {/* Header card */}
      <Card className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="recipe-recommendation-title"
              className="text-lg font-bold text-text-primary"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {t("recipe.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-text-tertiary">
              {t("recipe.subtitle")}
            </p>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-success/25 bg-success/10 px-4 py-2.5 sm:justify-end">
            <div>
              <p className="text-xs font-medium text-text-secondary">{t("recipe.availableLabel")}</p>
              <p className="text-xs text-text-tertiary">{t("recipe.availableSubtext")}</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-2xl font-bold tabular-nums text-success">{safeRemainingCalories}</p>
              <p className="text-xs text-text-tertiary">{t("recipe.remainingKcal")}</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Builder form */}
      <form onSubmit={generateRecipe} className="space-y-4 rounded-[var(--radius-xl)] border border-border bg-surface p-5">
        <fieldset className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <legend className="text-sm font-semibold text-text-primary">{t("recipe.budgetLegend")}</legend>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("recipe.budgetSubtext")}</p>
            </div>
            <span className="rounded-full border border-accent/25 bg-accent/10 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
              {t("recipe.budgetPercentBadge", { percent: budgetPercent })}
            </span>
          </div>

          {/* Quick budget buttons (min 44px) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BUDGET_OPTIONS.map((percent) => {
              const value = recipeBudgetForPercent(safeRemainingCalories, percent);
              const selected = calorieBudget === value;
              const percentText = percent === 100 ? t("recipe.budgetAll") : number(percent / 100, { style: "percent" });
              return (
                <button
                  key={percent}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateDraft({ budget: value })}
                  className={`flex min-h-12 flex-col justify-center rounded-[var(--radius-md)] border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${budgetButton(selected)}`}
                >
                  <span className="text-xs font-semibold">{percentText}</span>
                  <span className={`font-mono text-xs tabular-nums ${selected ? "text-accent" : "text-text-tertiary"}`}>
                    {value} kcal
                  </span>
                </button>
              );
            })}
          </div>

          <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
            <Input
              label={t("recipe.customBudget")}
              name="recipeCalorieBudget"
              type="number"
              min={1}
              max={safeRemainingCalories}
              step={1}
              value={calorieBudget}
              suffix="kcal"
              aria-invalid={!budgetIsValid}
              onChange={(event) => updateDraft({ budget: Math.floor(Number(event.target.value)) })}
            />
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-overlay" aria-hidden="true">
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${budgetPercent}%` }} />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-text-tertiary">
              <span className="font-mono tabular-nums">{t("recipe.budgetSelected", { budget: calorieBudget })}</span>
              <span className="font-mono tabular-nums">{t("recipe.budgetLeftAfter", { calories: caloriesAfterRecipe })}</span>
            </div>
            {!budgetIsValid && (
              <p role="alert" className="mt-1 text-xs text-danger">
                {t("recipe.budgetRangeError", { max: safeRemainingCalories })}
              </p>
            )}
          </div>
        </fieldset>

        {/* Meal idea input */}
        <div className="border-t border-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="recipeDescription" className="text-sm font-semibold text-text-primary">
              {t("recipe.ideaLabel")}
            </label>
            <span className="font-mono text-xs tabular-nums text-text-quaternary">
              {t("recipe.ideaCounter", { current: description.length, max: 500 })}
            </span>
          </div>
          <textarea
            id="recipeDescription"
            value={description}
            maxLength={500}
            rows={4}
            placeholder={t("recipe.ideaPlaceholder")}
            onChange={(event) => updateDraft({ description: event.target.value })}
            className="mt-2 w-full resize-y rounded-[var(--radius-md)] border border-border bg-surface-raised px-3.5 py-3 text-sm leading-relaxed text-text-primary outline-none transition-colors placeholder:text-text-quaternary hover:border-border-strong focus:border-accent focus:ring-1 focus:ring-accent"
          />
          <p className="mt-1 text-xs text-text-tertiary">{t("recipe.ideaHint")}</p>
        </div>

        {!apiKey && (
          <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-3.5" role="status">
            <p className="text-xs font-semibold text-warning">{t("recipe.keyNeeded.title")}</p>
            <p className="mt-0.5 text-xs text-text-secondary">{t("recipe.keyNeeded.desc")}</p>
            <Button type="button" size="sm" variant="secondary" className="mt-2.5 rounded-full" onClick={onOpenSettings}>
              {t("recipe.openSettings")}
            </Button>
          </div>
        )}

        {!hasRequestAllowance && (
          <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/10 p-3.5" role="status">
            <p className="text-xs font-semibold text-warning">{t("recipe.allowanceUsed.title")}</p>
            <p className="mt-0.5 text-xs text-text-secondary">{t("recipe.allowanceUsed.desc")}</p>
          </div>
        )}

        <p className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 text-xs leading-relaxed text-text-tertiary">
          {t("recipe.privacyNote")}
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

        <Button
          type="submit"
          size="lg"
          className="h-12 w-full rounded-full"
          disabled={!apiKey || !hasRequestAllowance || !budgetIsValid || !description.trim() || isGenerating}
        >
          <SparklesIcon className={`h-4 w-4 ${isGenerating ? "animate-pulse" : ""}`} />
          {isGenerating
            ? t("recipe.btn.creating")
            : recommendation
              ? t("recipe.btn.new")
              : t("recipe.btn.generate")}
        </Button>
        {isGenerating && (
          <p role="status" aria-live="polite" className="text-center text-xs text-text-tertiary">
            {t("recipe.progressText")}
          </p>
        )}
      </form>

      {/* Result or brief preview */}
      {recommendation && savedRecipe ? (
        <article data-testid="recipe-result" className="space-y-4" aria-labelledby="generated-recipe-title">
          <div className="rounded-[var(--radius-xl)] border border-success/30 bg-surface p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3
                  id="generated-recipe-title"
                  className="text-lg font-bold text-text-primary"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {recommendation.title}
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">{recommendation.summary}</p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-success/25 bg-success/10 px-3.5 py-2 text-left sm:text-right">
                <p className="font-mono text-xl font-bold tabular-nums text-success">{recommendation.totalCalories} kcal</p>
                <p className="text-xs text-text-tertiary">
                  {t("recipe.ofBudgetSelected", { budget: savedRecipe.calorieBudget })}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised p-2.5 text-center">
                <p className="font-mono text-sm font-bold tabular-nums text-text-primary">{recommendation.proteinG} g</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("macro.protein")}</p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised p-2.5 text-center">
                <p className="font-mono text-sm font-bold tabular-nums text-text-primary">{recommendation.carbsG} g</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("macro.carbs")}</p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised p-2.5 text-center">
                <p className="font-mono text-sm font-bold tabular-nums text-text-primary">{recommendation.fatG} g</p>
                <p className="mt-0.5 text-xs text-text-tertiary">{t("macro.fat")}</p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 text-xs text-text-tertiary">
              <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1">
                {t("recipe.prepTime", { min: recommendation.prepMinutes })}
              </span>
              <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1">
                {t("recipe.cookTime", { min: recommendation.cookMinutes })}
              </span>
              <span className="rounded-full border border-border bg-surface-raised px-2.5 py-1">
                {recommendation.portionNote}
              </span>
            </div>

            <p className="mt-3 text-xs text-text-tertiary">
              {savedRecipe.usedModel
                ? t("recipe.generatedWith", {
                    date: dateTime(savedRecipe.generatedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                    model: savedRecipe.usedModel,
                  })
                : t("recipe.generatedAt", {
                    date: dateTime(savedRecipe.generatedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                  })}
            </p>

            <div className="mt-4 flex flex-col gap-2 pt-2 sm:flex-row">
              <Button
                type="button"
                size="lg"
                variant="success"
                onClick={() => setConfirmOpen(true)}
                disabled={isLogged}
                className="h-12 w-full rounded-full sm:flex-1"
                aria-label="Add this recipe to today's food log"
              >
                {isLogged ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
                {isLogged ? t("recipe.btn.added") : t("recipe.btn.addToLog")}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="danger"
                onClick={() => setDeleteConfirmOpen(true)}
                className="h-12 w-full rounded-full sm:w-auto"
                aria-label="Delete this saved recipe"
              >
                <TrashIcon className="h-4 w-4" />
                {t("recipe.btn.delete")}
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            {/* Ingredients */}
            <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5" aria-labelledby="recipe-ingredients-title">
              <h4 id="recipe-ingredients-title" className="text-sm font-semibold text-text-primary">
                {t("recipe.ingredients")}
              </h4>
              <ul className="mt-3 divide-y divide-border">
                {recommendation.ingredients.map((ingredient, index) => (
                  <li key={`${ingredient.name}-${index}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className="text-xs text-text-secondary">{ingredient.name}</span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-text-primary">{ingredient.amount}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Method */}
            <div className="rounded-[var(--radius-xl)] border border-border bg-surface p-5" aria-labelledby="recipe-steps-title">
              <h4 id="recipe-steps-title" className="text-sm font-semibold text-text-primary">
                {t("recipe.method")}
              </h4>
              <ol className="mt-3 space-y-3">
                {recommendation.steps.map((step, index) => (
                  <li key={`${index}-${step}`} className="flex gap-3 text-xs leading-relaxed text-text-secondary">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-success/25 bg-success/15 font-mono text-xs font-bold tabular-nums text-success">
                      {index + 1}
                    </span>
                    <span className="pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {recommendation.tips.length > 0 && (
              <div className="rounded-[var(--radius-xl)] border border-accent/25 bg-surface p-5" aria-labelledby="recipe-tips-title">
                <h4 id="recipe-tips-title" className="text-xs font-semibold text-accent">
                  {t("recipe.tips")}
                </h4>
                <ul className="mt-2 space-y-2 text-xs leading-relaxed text-text-secondary">
                  {recommendation.tips.map((tip) => (
                    <li key={tip} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </article>
      ) : (
        <aside className="rounded-[var(--radius-xl)] border border-border bg-surface p-5" aria-label="Recipe preview">
          <div>
            <h3 className="text-base font-semibold text-text-primary">{t("recipe.preview.title")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">{t("recipe.preview.desc")}</p>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 text-center">
              <p className="font-mono text-base font-bold tabular-nums text-accent">{calorieBudget}</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("recipe.preview.max")}</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 text-center">
              <p className="font-mono text-base font-bold tabular-nums text-text-primary">{caloriesAfterRecipe}</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("recipe.preview.kept")}</p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 text-center">
              <p className="font-mono text-base font-bold tabular-nums text-text-primary">{budgetPercent}%</p>
              <p className="mt-0.5 text-xs text-text-tertiary">{t("recipe.preview.balance")}</p>
            </div>
          </div>

          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-semibold text-text-tertiary">{t("recipe.preview.request")}</p>
            <p className={`mt-1.5 text-xs leading-relaxed ${description.trim() ? "text-text-secondary" : "text-text-quaternary"}`}>
              {description.trim() || t("recipe.preview.empty")}
            </p>
          </div>

          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-semibold text-text-tertiary">{t("recipe.preview.willReturn")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[t("recipe.preview.itemIngredients"), t("recipe.preview.itemMethod"), t("recipe.preview.itemMacros")].map((label) => (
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
        open={confirmOpen && !!recommendation}
        title={t("recipe.dialog.addTitle")}
        description={
          recommendation
            ? t("recipe.dialog.addBody", {
                title: recommendation.title,
                calories: recommendation.totalCalories,
              })
            : t("recipe.dialog.addTitle")
        }
        confirmLabel={t("recipe.dialog.addConfirm")}
        confirmVariant="success"
        onConfirm={addRecipeToLog}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmDialog
        open={deleteConfirmOpen && !!recommendation}
        title={t("recipe.dialog.deleteTitle")}
        description={
          recommendation
            ? t("recipe.dialog.deleteBody", { title: recommendation.title })
            : t("recipe.dialog.deleteTitle")
        }
        confirmLabel={t("recipe.dialog.deleteConfirm")}
        confirmVariant="danger"
        onConfirm={handleDeleteRecipe}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </section>
  );
}
