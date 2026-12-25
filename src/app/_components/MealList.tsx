"use client";

import type { FoodEntry } from "@/lib/storage";
import { formatGrams, formatKcal } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { EntryImage } from "./EntryImage";
import { PlusIcon, TrashIcon } from "./ui";

/** The day's logged meals, newest last, each opening its full breakdown on tap. */
export function MealList({
  entries,
  totalKcal,
  caffeineMg,
  onOpen,
  onDelete,
  onAdd,
}: {
  entries: FoodEntry[];
  totalKcal: number;
  caffeineMg: number;
  onOpen: (entry: FoodEntry) => void;
  onDelete: (entry: FoodEntry) => void;
  onAdd: () => void;
}) {
  const { t, plural, number } = useI18n();

  return (
    <section aria-labelledby="meal-list-title">
      <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
        <h2 id="meal-list-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
          {t("meals.title")}
        </h2>
        {entries.length > 0 && (
          <p className="text-[13px] text-text-tertiary">
            {plural(entries.length, "meals.count.one", "meals.count.other")} · {t("meals.totalKcal", { kcal: number(Math.round(totalKcal)) })}
          </p>
        )}
      </div>

      {caffeineMg > 0 && <p className="mb-3 px-1 text-[13px] text-warning">{t("meals.caffeine", { mg: number(caffeineMg) })}</p>}

      {entries.length === 0 ? (
        <div className="flex flex-col items-center rounded-[var(--radius-xl)] border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
          <p className="text-base font-semibold text-text-primary">{t("meals.empty")}</p>
          <p className="mt-1 max-w-xs text-sm text-text-tertiary">{t("meals.emptyHint")}</p>
          <button
            type="button"
            onClick={onAdd}
            className="mt-5 inline-flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-[#071019] outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <PlusIcon className="h-5 w-5" />
            {t("meals.addFirst")}
          </button>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center gap-1 border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => onOpen(entry)}
                aria-label={t("meals.viewDetails", { name: entry.mealName })}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 pr-1 text-left outline-none transition-colors active:bg-surface-raised focus-visible:bg-surface-raised"
              >
                <EntryImage imageId={entry.imageId} legacyImageUrl={entry.imageUrl} alt="" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-semibold text-text-primary">{entry.mealName}</span>
                    <span className="shrink-0 font-mono text-[15px] font-semibold text-accent tabular-nums">
                      {formatKcal(entry.totalCalories)}
                      <span className="ml-0.5 text-xs font-medium text-text-tertiary">kcal</span>
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-xs text-text-tertiary tabular-nums">
                    {t("meals.macroLine", {
                      protein: formatGrams(entry.totalProteinG),
                      carbs: formatGrams(entry.totalCarbsG),
                      fat: formatGrams(entry.totalFatG),
                    })}
                  </span>
                  <span className="mt-1 block truncate text-xs text-text-tertiary">
                    {entry.notes ? `${t("meals.noteSaved")} · ` : ""}
                    {entry.items.map((item) => item.name).join(", ")}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(entry)}
                aria-label={t("meals.delete", { name: entry.mealName })}
                className="mr-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-text-tertiary outline-none transition-colors active:bg-danger/15 active:text-danger focus-visible:ring-2 focus-visible:ring-accent"
              >
                <TrashIcon className="h-5 w-5" />
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={onAdd}
              className="flex h-14 w-full items-center justify-center gap-2 text-[15px] font-semibold text-accent outline-none transition-colors active:bg-surface-raised focus-visible:bg-surface-raised"
            >
              <PlusIcon className="h-5 w-5" />
              {t("meals.addAnother")}
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
