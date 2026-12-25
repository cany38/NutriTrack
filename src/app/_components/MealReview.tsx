"use client";

import type { MacroResult } from "@/lib/storage";
import { formatGrams, formatKcal } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { CheckIcon } from "./ui";

export interface PendingTotals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  caffeineMg: number;
}

/**
 * The estimate Gemini returned, laid out for a last look before it is saved: a
 * name for the meal, the totals, every detected item, and one clear save action.
 */
export function MealReview({
  items,
  totals,
  mealName,
  onMealNameChange,
  model,
  dayLabel,
  saveError,
  onSave,
  onCancel,
}: {
  items: MacroResult[];
  totals: PendingTotals;
  mealName: string;
  onMealNameChange: (name: string) => void;
  model?: string;
  dayLabel: string;
  saveError: string | null;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t, plural } = useI18n();

  return (
    <section aria-labelledby="meal-review-title" className="rounded-[var(--radius-xl)] border border-success/25 bg-surface p-5">
      <h2 id="meal-review-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
        {t("review.title")}
      </h2>
      <p className="mt-0.5 text-sm text-text-tertiary">{t("review.subtitle", { day: dayLabel })}</p>

      <label className="mt-4 block">
        <span className="text-sm font-medium text-text-secondary">{t("review.mealName")}</span>
        <input
          value={mealName}
          onChange={(event) => onMealNameChange(event.target.value)}
          placeholder={t("review.mealNamePlaceholder")}
          maxLength={200}
          className="mt-1.5 h-12 w-full rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 text-base text-text-primary outline-none placeholder:text-text-quaternary focus:border-accent"
        />
      </label>

      <div className="mt-4 rounded-[var(--radius-lg)] bg-surface-raised p-4">
        <p className="font-mono text-3xl font-bold text-text-primary tabular-nums">
          {formatKcal(totals.calories)}
          <span className="ml-1 text-base font-medium text-text-tertiary">kcal</span>
        </p>
        <p className="mt-1 font-mono text-sm text-text-secondary tabular-nums">
          {t("meals.macroLine", { protein: formatGrams(totals.proteinG), carbs: formatGrams(totals.carbsG), fat: formatGrams(totals.fatG) })}
        </p>
        {totals.caffeineMg > 0 && (
          <p className="mt-2 text-[13px] text-warning">{t("review.caffeine", { mg: Math.round(totals.caffeineMg) })}</p>
        )}
      </div>

      <h3 className="mt-5 text-sm font-semibold text-text-secondary">{plural(items.length, "review.items.one", "review.items.other")}</h3>
      <ul className="mt-2 divide-y divide-border overflow-hidden rounded-[var(--radius-lg)] border border-border">
        {items.map((item, index) => (
          <li key={index} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-text-primary">{item.name}</p>
              <p className="text-[13px] text-text-tertiary">{item.quantity}</p>
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums">
              <p className="text-[15px] font-semibold text-text-primary">{formatKcal(item.calories)} kcal</p>
              <p className="text-xs text-text-tertiary">
                {t("review.itemMacros", { protein: formatGrams(item.proteinG), carbs: formatGrams(item.carbsG), fat: formatGrams(item.fatG) })}
              </p>
              {item.caffeineMg !== undefined && item.caffeineMg > 0 && (
                <p className="text-xs text-warning">{t("review.itemCaffeine", { mg: Math.round(item.caffeineMg) })}</p>
              )}
            </div>
          </li>
        ))}
      </ul>

      {model && <p className="mt-3 text-xs text-text-tertiary">{t("review.model", { model })}</p>}

      {saveError && <p role="alert" className="mt-3 rounded-[var(--radius-md)] bg-danger/10 p-3 text-sm text-danger">{saveError}</p>}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <button
          type="button"
          onClick={onSave}
          className="flex h-13 items-center justify-center gap-2 rounded-full bg-success text-base font-semibold text-[#07130c] outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-success focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          <CheckIcon className="h-5 w-5" />
          {t("review.save")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex h-13 items-center justify-center rounded-full border border-border px-5 text-base font-medium text-text-secondary outline-none transition-colors active:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
        >
          {t("common.discard")}
        </button>
      </div>
    </section>
  );
}
