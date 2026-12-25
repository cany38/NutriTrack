"use client";

import { useMemo, useState, type FormEvent } from "react";
import { DAILY_MODEL_SCAN_LIMIT, GEMINI_MODELS, type GeminiModel } from "@/lib/gemini-models";
import { buildGeminiRequest, recordGeminiResponseUsage } from "@/lib/gemini-client";
import { notifyGeminiResult } from "@/lib/notifications";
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
import { Button, CheckIcon, ConfirmDialog, Input, PlusIcon, SparklesIcon, TrashIcon } from "./ui";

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
}): RecipeRecommendationRequest {
  return {
    action: "generate",
    day: input.day,
    remainingCalories: input.remainingCalories,
    calorieBudget: input.calorieBudget,
    description: input.description.trim(),
    excludedModels: input.excludedModels,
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

function budgetButton(selected: boolean): string {
  return selected
    ? "border-accent/45 bg-accent/12 text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-accent)_10%,transparent)]"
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
  const message = feedback.scope === scope ? feedback.message : null;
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
      setFeedback({ scope, error: "No calories remain for this day.", message: null });
      return;
    }
    if (!budgetIsValid) {
      setFeedback({ scope, error: "Choose a calorie amount within today's remaining calories.", message: null });
      return;
    }
    if (!description.trim()) {
      setFeedback({ scope, error: "Describe the recipe you would like.", message: null });
      return;
    }
    if (!apiKey) {
      setFeedback({ scope, error: "Add a Gemini API key in settings before creating a recipe.", message: null });
      return;
    }
    if (!hasRequestAllowance) {
      setFeedback({ scope, error: "The Gemini request allowance is used for today. Try again after the daily reset.", message: null });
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
        })),
      });
      const data = (await response.json()) as RecipeRecommendationResponse & { error?: string };
      recordGeminiResponseUsage(profileId, quotaDay, data);
      if (!response.ok) {
        const message = data.error || "Gemini could not create this recipe.";
        setFeedback({ scope, error: message, message: null });
        notifyGeminiResult({ kind: "recipe", ok: false, detail: message });
        return;
      }

      const cleanRecommendation = sanitizeRecipeRecommendation(data, calorieBudget);
      if (!cleanRecommendation) {
        const message = "Gemini returned a recipe outside the selected calorie limit. Try again.";
        setFeedback({ scope, error: message, message: null });
        notifyGeminiResult({ kind: "recipe", ok: false, detail: message });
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
      setFeedback({ scope, error: null, message: "Your recipe is ready and saved for this day." });
      notifyGeminiResult({
        kind: "recipe",
        ok: true,
        detail: `${cleanRecommendation.title}, ${cleanRecommendation.totalCalories} kcal`,
      });
    } catch {
      const message = "A network or local storage error stopped recipe creation. Try again.";
      setFeedback({ scope, error: message, message: null });
      notifyGeminiResult({ kind: "recipe", ok: false, detail: message });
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
      setFeedback({ scope, error: null, message: "Recipe added to today's food log." });
    } catch {
      setConfirmOpen(false);
      setFeedback({ scope, error: "Could not add this recipe to the food log. Try again.", message: null });
    }
  }

  function handleDeleteRecipe() {
    try {
      deleteRecipeRecommendation(profileId, day);
      setDeleteConfirmOpen(false);
      setConfirmOpen(false);
      setLoggedScope(null);
      setFeedback({ scope, error: null, message: "Recipe removed for this day." });
    } catch {
      setDeleteConfirmOpen(false);
      setFeedback({ scope, error: "Could not delete this recipe. Try again.", message: null });
    }
  }

  if (safeRemainingCalories <= 0) {
    return (
      <section
        data-testid="recipe-recommendation-panel"
        aria-labelledby="recipe-recommendation-title"
        className="rounded-[var(--radius-lg)] border border-warning/30 bg-surface p-5 sm:p-6"
      >
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-warning">Recipe builder unavailable</p>
        <h2 id="recipe-recommendation-title" className="mt-2 text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          No calories left for this day
        </h2>
        <p role="alert" className="mt-3 max-w-2xl rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-4 text-xs leading-relaxed text-text-secondary">
          The calorie target is already filled or exceeded. Adjust the food entries for {formatDay(day)} before generating a recipe.
        </p>
        <Button type="button" size="lg" className="mt-5" disabled>
          <SparklesIcon className="h-4 w-4" />
          Generate recipe
        </Button>
      </section>
    );
  }

  return (
    <section
      data-testid="recipe-recommendation-panel"
      aria-labelledby="recipe-recommendation-title"
      aria-busy={isGenerating}
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface"
    >
      <header className="border-b border-border bg-surface-raised/25 px-5 py-5 sm:px-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">Recipe builder</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 id="recipe-recommendation-title" className="text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
              Turn today&apos;s balance into a meal
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-text-tertiary">Set the calorie limit and describe the meal. Gemini will build the ingredients, method, and estimated macros.</p>
          </div>
          <div className="flex min-w-[13rem] items-center justify-between gap-5 rounded-[var(--radius-md)] border border-success/25 bg-success/8 px-4 py-3">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-text-tertiary">Today</p>
              <p className="mt-1 text-xs text-text-secondary">Available to use</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-2xl font-semibold text-success">{safeRemainingCalories}</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-text-tertiary">kcal remaining</p>
            </div>
          </div>
        </div>
      </header>

      <div className="grid items-start gap-5 p-5 sm:p-6 xl:grid-cols-[0.9fr_1.1fr]">
        <form onSubmit={generateRecipe} className="space-y-5 rounded-[var(--radius-md)] border border-border bg-bg/45 p-4 sm:p-5">
          <fieldset>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <legend className="text-sm font-semibold text-text-primary">Calorie budget</legend>
                <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">This is the maximum for the whole recipe.</p>
              </div>
              <div className="rounded-full border border-accent/25 bg-accent/8 px-2.5 py-1 font-mono text-[10px] font-semibold text-accent">
                {budgetPercent}% of today&apos;s balance
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {BUDGET_OPTIONS.map((percent) => {
                const value = recipeBudgetForPercent(safeRemainingCalories, percent);
                const selected = calorieBudget === value;
                return (
                  <button
                    key={percent}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateDraft({ budget: value })}
                    className={`min-h-[3.75rem] rounded-[var(--radius-sm)] border px-2 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${budgetButton(selected)}`}
                  >
                    <span className="block text-xs font-semibold">{percent === 100 ? "All" : `${percent}%`}</span>
                    <span className={`mt-1 block font-mono text-[10px] ${selected ? "text-accent/80" : "text-text-tertiary"}`}>{value} kcal</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 rounded-[var(--radius-sm)] border border-border bg-surface p-3">
              <Input
                label="Custom calorie limit"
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
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-overlay" aria-hidden="true">
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${budgetPercent}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-[10px] text-text-tertiary">
                <span>{calorieBudget} kcal selected</span>
                <span>{caloriesAfterRecipe} kcal left after this meal</span>
              </div>
              {!budgetIsValid && <p role="alert" className="mt-1.5 text-[11px] text-danger">Enter a value from 1 to {safeRemainingCalories} kcal.</p>}
            </div>
          </fieldset>

          <div className="border-t border-border pt-5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="recipeDescription" className="text-sm font-semibold text-text-primary">Meal idea</label>
              <span className="font-mono text-[10px] text-text-quaternary">{description.length} of 500</span>
            </div>
            <textarea
              id="recipeDescription"
              value={description}
              maxLength={500}
              rows={5}
              placeholder="For example, a warm chicken meal with rice, no dairy"
              onChange={(event) => updateDraft({ description: event.target.value })}
              className="mt-2 w-full resize-y rounded-[var(--radius-sm)] border border-border bg-surface-raised px-3 py-2.5 text-sm leading-relaxed text-text-primary outline-none transition-colors placeholder:text-text-quaternary hover:border-border-strong focus:border-accent focus:ring-1 focus:ring-accent"
            />
            <p className="mt-1.5 text-[10px] leading-relaxed text-text-tertiary">Mention ingredients, cuisine, allergies, foods to avoid, or preparation preferences.</p>
          </div>

          {!apiKey && (
            <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-4" role="status">
              <p className="text-xs font-semibold text-warning">Gemini key needed</p>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">Add the key for this profile before creating a recipe.</p>
              <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={onOpenSettings}>Open settings</Button>
            </div>
          )}

          {!hasRequestAllowance && (
            <div className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/8 p-4" role="status">
              <p className="text-xs font-semibold text-warning">Daily Gemini allowance used</p>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">Recipe creation becomes available again after the daily reset.</p>
            </div>
          )}

          <p className="rounded-[var(--radius-sm)] border border-border bg-surface p-3 text-[10px] leading-relaxed text-text-tertiary">
            Only the selected day, calorie amounts, and your recipe description are sent to Gemini. Generated nutrition values are estimates.
          </p>

          {error && <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/25 bg-danger-bg p-3 text-xs leading-relaxed text-danger">{error}</p>}
          {message && <p role="status" aria-live="polite" className="rounded-[var(--radius-sm)] border border-success/25 bg-success/8 p-3 text-xs leading-relaxed text-success">{message}</p>}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={!apiKey || !hasRequestAllowance || !budgetIsValid || !description.trim() || isGenerating}
          >
            <SparklesIcon className={`h-4 w-4 ${isGenerating ? "animate-pulse" : ""}`} />
            {isGenerating ? "Creating your recipe" : recommendation ? "Generate a new recipe" : "Generate recipe"}
          </Button>
          {isGenerating && <p role="status" aria-live="polite" className="text-center text-[11px] text-text-tertiary">Gemini is building a recipe within your calorie limit.</p>}
        </form>

        <div className="min-w-0">
          {recommendation && savedRecipe ? (
            <article data-testid="recipe-result" className="space-y-4" aria-labelledby="generated-recipe-title">
              <div className="rounded-[var(--radius-md)] border border-success/25 bg-success/8 p-5">
                <div className="flex flex-wrap items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-success">Saved recipe</p>
                    <h3 id="generated-recipe-title" className="mt-1 text-xl font-semibold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>{recommendation.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-text-secondary">{recommendation.summary}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    <div className="rounded-[var(--radius-sm)] border border-success/20 bg-surface/75 px-3 py-2 text-right">
                      <p className="font-mono text-lg font-semibold text-success">{recommendation.totalCalories} kcal</p>
                      <p className="text-[10px] text-text-tertiary">of {savedRecipe.calorieBudget} kcal selected</p>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="success"
                        onClick={() => setConfirmOpen(true)}
                        disabled={isLogged}
                        aria-label="Add this recipe to today's food log"
                      >
                        {isLogged ? <CheckIcon className="h-4 w-4" /> : <PlusIcon className="h-4 w-4" />}
                        {isLogged ? "Added to food log" : "Add to food log"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => setDeleteConfirmOpen(true)}
                        aria-label="Delete this saved recipe"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3 text-center"><p className="font-mono text-sm font-semibold text-text-primary">{recommendation.proteinG} g</p><p className="mt-1 text-[10px] text-text-tertiary">Protein</p></div>
                  <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3 text-center"><p className="font-mono text-sm font-semibold text-text-primary">{recommendation.carbsG} g</p><p className="mt-1 text-[10px] text-text-tertiary">Carbs</p></div>
                  <div className="rounded-[var(--radius-sm)] border border-border bg-surface/65 p-3 text-center"><p className="font-mono text-sm font-semibold text-text-primary">{recommendation.fatG} g</p><p className="mt-1 text-[10px] text-text-tertiary">Fat</p></div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-text-tertiary">
                  <span className="rounded-full border border-border bg-surface px-2.5 py-1">Prep {recommendation.prepMinutes} min</span>
                  <span className="rounded-full border border-border bg-surface px-2.5 py-1">Cook {recommendation.cookMinutes} min</span>
                  <span className="rounded-full border border-border bg-surface px-2.5 py-1">{recommendation.portionNote}</span>
                </div>
                <p className="mt-3 text-[10px] text-text-tertiary">Generated {formatGeneratedAt(savedRecipe.generatedAt)}{savedRecipe.usedModel ? ` with ${savedRecipe.usedModel}` : ""}</p>
              </div>

              <div className="grid gap-4 lg:grid-cols-[0.78fr_1.22fr]">
                <section className="rounded-[var(--radius-md)] border border-border bg-surface/80 p-4" aria-labelledby="recipe-ingredients-title">
                  <h4 id="recipe-ingredients-title" className="text-sm font-semibold text-text-primary">Ingredients</h4>
                  <ul className="mt-3 divide-y divide-border">
                    {recommendation.ingredients.map((ingredient, index) => (
                      <li key={`${ingredient.name}-${index}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <span className="text-xs text-text-secondary">{ingredient.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-text-primary">{ingredient.amount}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="rounded-[var(--radius-md)] border border-border bg-surface/80 p-4" aria-labelledby="recipe-steps-title">
                  <h4 id="recipe-steps-title" className="text-sm font-semibold text-text-primary">Method</h4>
                  <ol className="mt-3 space-y-3">
                    {recommendation.steps.map((step, index) => (
                      <li key={`${index}-${step}`} className="flex gap-3 text-xs leading-relaxed text-text-secondary">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-success/20 bg-success/10 font-mono text-[10px] font-semibold text-success">{index + 1}</span>
                        <span className="pt-0.5">{step}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>

              {recommendation.tips.length > 0 && (
                <section className="rounded-[var(--radius-md)] border border-accent/20 bg-accent/8 p-4" aria-labelledby="recipe-tips-title">
                  <h4 id="recipe-tips-title" className="text-xs font-semibold text-accent">Useful tips</h4>
                  <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-text-secondary">
                    {recommendation.tips.map((tip) => <li key={tip}>{tip}</li>)}
                  </ul>
                </section>
              )}
            </article>
          ) : (
            <aside className="overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface/80" aria-label="Recipe preview">
              <div className="border-b border-border bg-accent/6 p-5">
                <div className="flex items-start gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-accent/20 bg-accent/10 text-accent"><SparklesIcon className="h-5 w-5" /></span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">Recipe preview</p>
                    <h3 className="mt-1 text-base font-semibold text-text-primary">Your meal brief is ready</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-text-tertiary">Generate when the calorie limit and meal idea look right.</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
                <div className="bg-surface px-4 py-4">
                  <p className="font-mono text-lg font-semibold text-accent">{calorieBudget}</p>
                  <p className="mt-1 text-[10px] text-text-tertiary">kcal maximum</p>
                </div>
                <div className="bg-surface px-4 py-4">
                  <p className="font-mono text-lg font-semibold text-text-primary">{caloriesAfterRecipe}</p>
                  <p className="mt-1 text-[10px] text-text-tertiary">kcal kept</p>
                </div>
                <div className="col-span-2 bg-surface px-4 py-4 sm:col-span-1">
                  <p className="font-mono text-lg font-semibold text-text-primary">{budgetPercent}%</p>
                  <p className="mt-1 text-[10px] text-text-tertiary">of balance</p>
                </div>
              </div>

              <div className="p-5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">Meal request</p>
                <p className={`mt-2 min-h-12 text-xs leading-relaxed ${description.trim() ? "text-text-secondary" : "text-text-quaternary"}`}>
                  {description.trim() || "Describe ingredients, cuisine, allergies, or the kind of meal you feel like eating."}
                </p>
                <div className="mt-5 border-t border-border pt-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">Gemini will return</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    {["Ingredients", "Method", "Estimated macros"].map((label) => (
                      <div key={label} className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-bg/35 px-3 py-2.5 text-[11px] text-text-secondary">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                        {label}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen && !!recommendation}
        title="Add to food log"
        description={
          recommendation
            ? `Add ${recommendation.title} with ${recommendation.totalCalories} kcal to today's food log. You will see it in Log Food.`
            : "Add this recipe to today's food log."
        }
        confirmLabel="Add to food log"
        confirmVariant="success"
        onConfirm={addRecipeToLog}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmDialog
        open={deleteConfirmOpen && !!recommendation}
        title="Delete recipe"
        description={
          recommendation
            ? `Delete ${recommendation.title} for this day. This cannot be undone.`
            : "Delete this saved recipe."
        }
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={handleDeleteRecipe}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </section>
  );
}
