"use client";

import { useEffect } from "react";
import type { FoodEntry } from "@/lib/storage";
import { formatGrams, formatKcal } from "@/lib/format";
import { EntryImage } from "./EntryImage";
import { Button, CameraIcon, XIcon } from "./ui";

function recordedTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Saved meal";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function MacroSummary({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/70 p-3">
      <div className={`mb-2 h-1 w-7 rounded-full ${tone}`} />
      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">{label}</p>
      <p className="mt-1 font-mono text-base font-semibold text-text-primary">{value}</p>
    </div>
  );
}

export function MealDetailDialog({ entry, onClose }: { entry: FoodEntry | null; onClose: () => void }) {
  useEffect(() => {
    if (!entry) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [entry, onClose]);

  if (!entry) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="meal-detail-title">
      <button type="button" aria-label="Close meal details" className="absolute inset-0 cursor-default bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-[var(--radius-xl)] border border-border-strong bg-surface shadow-[0_28px_90px_rgba(0,0,0,0.55)]">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border bg-surface/95 px-5 py-4 backdrop-blur sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
              <CameraIcon className="h-3.5 w-3.5" />
              Meal details
            </div>
            <h2 id="meal-detail-title" className="mt-1 truncate text-xl font-bold text-text-primary">{entry.mealName}</h2>
            <p className="mt-0.5 text-xs text-text-tertiary">{recordedTime(entry.createdAt)}</p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} aria-label="Close meal details">
            <XIcon className="h-4 w-4" />
            Close
          </Button>
        </div>

        <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <div className="space-y-4">
            <EntryImage imageId={entry.imageId} legacyImageUrl={entry.imageUrl} alt={entry.mealName} variant="detail" />

            {entry.notes && (
              <section className="rounded-[var(--radius-md)] border border-accent/20 bg-accent/8 p-4" aria-label="Saved note">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">Saved note</p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-text-primary">{entry.notes}</p>
              </section>
            )}

            {entry.modelUsed && (
              <div className="flex items-center justify-between rounded-[var(--radius-sm)] border border-border bg-surface-raised/50 px-3 py-2 text-[11px] text-text-tertiary">
                <span>{entry.modelUsed === "manual" ? "Source" : "Analyzed with"}</span>
                <span className="font-mono text-accent">{entry.modelUsed === "manual" ? "Entered by hand" : entry.modelUsed}</span>
              </div>
            )}
          </div>

          <div className="space-y-5">
            <section>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">Nutrition total</p>
              <div className="grid grid-cols-2 gap-2">
                <MacroSummary label="Calories" value={`${formatKcal(entry.totalCalories)} kcal`} tone="bg-accent" />
                <MacroSummary label="Protein" value={`${formatGrams(entry.totalProteinG)} g`} tone="bg-danger" />
                <MacroSummary label="Carbs" value={`${formatGrams(entry.totalCarbsG)} g`} tone="bg-text-primary" />
                <MacroSummary label="Fats" value={`${formatGrams(entry.totalFatG)} g`} tone="bg-warning" />
              </div>
              {(entry.totalCaffeineMg ?? 0) > 0 && (
                <p className="mt-2 rounded-[var(--radius-sm)] border border-warning/20 bg-warning/8 px-3 py-2 text-[11px] text-text-secondary">
                  Counted <span className="font-mono font-semibold text-warning">{entry.totalCaffeineMg} mg</span> of caffeine toward this day&apos;s Daily Check In.
                </p>
              )}
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">Food breakdown</p>
                <span className="rounded-full border border-border bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-text-secondary">{entry.items.length} items</span>
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-raised/45">
                {entry.items.map((item, index) => (
                  <div key={`${item.name}-${index}`} className="p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-text-primary">{item.name}</p>
                        <p className="mt-0.5 text-xs text-text-tertiary">{item.quantity}</p>
                      </div>
                      <p className="shrink-0 font-mono text-sm font-semibold text-accent">{formatKcal(item.calories)} kcal</p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-text-secondary">
                      <span className="rounded-full border border-danger/20 bg-danger/8 px-2 py-1">Protein {formatGrams(item.proteinG)} g</span>
                      <span className="rounded-full border border-border bg-surface px-2 py-1">Carbs {formatGrams(item.carbsG)} g</span>
                      <span className="rounded-full border border-warning/20 bg-warning/8 px-2 py-1">Fats {formatGrams(item.fatG)} g</span>
                      {(item.caffeineMg ?? 0) > 0 && (
                        <span className="rounded-full border border-warning/35 bg-warning/12 px-2 py-1 text-warning">Caffeine {item.caffeineMg} mg</span>
                      )}
                      <span className="rounded-full border border-success/20 bg-success/8 px-2 py-1 capitalize">{entry.modelUsed === "manual" ? "Values entered by hand" : `${item.confidence} confidence`}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
