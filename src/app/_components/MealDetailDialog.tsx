"use client";

import type { FoodEntry } from "@/lib/storage";
import { formatGrams, formatKcal } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { EntryImage } from "./EntryImage";
import { Sheet } from "./Sheet";

const CONFIDENCE: Record<FoodEntry["items"][number]["confidence"], MessageKey> = {
  high: "detail.confidence.high",
  medium: "detail.confidence.medium",
  low: "detail.confidence.low",
};

function Total({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="rounded-[var(--radius-md)] bg-surface-raised px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs text-text-tertiary">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
        {label}
      </p>
      <p className="mt-1 font-mono text-base font-semibold text-text-primary tabular-nums">{value}</p>
    </div>
  );
}

export function MealDetailDialog({ entry, onClose }: { entry: FoodEntry | null; onClose: () => void }) {
  const { t, plural, dateTime } = useI18n();

  return (
    <Sheet
      open={entry !== null}
      onClose={onClose}
      labelledBy="meal-detail-title"
      title={entry?.mealName ?? ""}
      subtitle={entry ? dateTime(entry.createdAt, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : undefined}
    >
      {entry && (
        <div className="space-y-5">
          <EntryImage imageId={entry.imageId} legacyImageUrl={entry.imageUrl} alt={entry.mealName} variant="detail" />

          <section aria-label={t("detail.totals")}>
            <div className="grid grid-cols-2 gap-2">
              <Total label={t("summary.calories")} value={`${formatKcal(entry.totalCalories)} kcal`} color="var(--accent)" />
              <Total label={t("macro.protein")} value={`${formatGrams(entry.totalProteinG)} g`} color="var(--macro-protein)" />
              <Total label={t("macro.carbs")} value={`${formatGrams(entry.totalCarbsG)} g`} color="var(--macro-carbs)" />
              <Total label={t("macro.fat")} value={`${formatGrams(entry.totalFatG)} g`} color="var(--macro-fat)" />
            </div>
            {(entry.totalCaffeineMg ?? 0) > 0 && (
              <p className="mt-2 rounded-[var(--radius-md)] bg-warning/10 px-3 py-2 text-[13px] text-text-secondary">
                {t("detail.caffeine", { mg: entry.totalCaffeineMg ?? 0 })}
              </p>
            )}
          </section>

          {entry.notes && (
            <section aria-labelledby="meal-note-title" className="rounded-[var(--radius-lg)] bg-accent/[0.08] p-4">
              <h3 id="meal-note-title" className="text-sm font-semibold text-accent">{t("detail.note")}</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed text-text-primary">{entry.notes}</p>
            </section>
          )}

          <section aria-labelledby="meal-items-title">
            <h3 id="meal-items-title" className="mb-2 text-sm font-semibold text-text-secondary">
              {plural(entry.items.length, "detail.items.one", "detail.items.other")}
            </h3>
            <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-lg)] border border-border">
              {entry.items.map((item, index) => (
                <li key={`${item.name}-${index}`} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-text-primary">{item.name}</p>
                      <p className="mt-0.5 text-[13px] text-text-tertiary">{item.quantity}</p>
                    </div>
                    <p className="shrink-0 font-mono text-[15px] font-semibold text-accent tabular-nums">{formatKcal(item.calories)} kcal</p>
                  </div>
                  <p className="mt-2 font-mono text-xs text-text-secondary tabular-nums">
                    {t("meals.macroLine", { protein: formatGrams(item.proteinG), carbs: formatGrams(item.carbsG), fat: formatGrams(item.fatG) })}
                    {(item.caffeineMg ?? 0) > 0 && <span className="text-warning"> · {t("review.itemCaffeine", { mg: item.caffeineMg ?? 0 })}</span>}
                  </p>
                  <p className="mt-1 text-xs text-text-tertiary">{entry.modelUsed === "manual" ? t("detail.manualItem") : t(CONFIDENCE[item.confidence])}</p>
                </li>
              ))}
            </ul>
          </section>

          {entry.modelUsed && (
            <p className="text-xs text-text-tertiary">
              {entry.modelUsed === "manual" ? t("detail.manual") : t("review.model", { model: entry.modelUsed })}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
