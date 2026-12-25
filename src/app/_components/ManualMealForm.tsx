"use client";

import { useState } from "react";
import { addEntry } from "@/lib/storage";
import { buildManualEntry } from "@/lib/manual-meal";
import { useI18n } from "@/lib/i18n";
import { Button, Input } from "./ui";

function parseNumber(raw: string): number {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return 0;
  return Number(normalized);
}

/** A small form for logging a meal from numbers the user already knows. */
export function ManualMealForm({ profileId, day }: { profileId: string; day: string }) {
  const { t, message } = useI18n();
  const [name, setName] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const result = buildManualEntry({
      profileId,
      day,
      name,
      calories: parseNumber(calories),
      proteinG: parseNumber(protein),
      carbsG: parseNumber(carbs),
      fatG: parseNumber(fat),
    });
    if (!result.ok) {
      setError(message(result.error));
      return;
    }
    try {
      addEntry(result.entry);
      setName("");
      setCalories("");
      setProtein("");
      setCarbs("");
      setFat("");
      setSaved(true);
    } catch {
      setError(t("manual.saveError"));
    }
  }

  return (
    <section data-testid="manual-meal-form" aria-labelledby="manual-meal-title" className="rounded-[var(--radius-xl)] border border-border bg-surface p-5">
      <h2 id="manual-meal-title" className="text-lg font-bold text-text-primary" style={{ fontFamily: "var(--font-display)" }}>
        {t("manual.title")}
      </h2>
      <p className="mt-1 text-sm text-text-tertiary">{t("manual.hint")}</p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <Input
          label={t("manual.name")}
          name="manualMealName"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
          placeholder={t("manual.namePlaceholder")}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t("manual.calories")}
            name="manualCalories"
            type="text"
            inputMode="decimal"
            value={calories}
            onChange={(event) => {
              setCalories(event.target.value);
              setSaved(false);
            }}
            suffix="kcal"
          />
          <Input
            label={t("manual.protein")}
            name="manualProtein"
            type="text"
            inputMode="decimal"
            value={protein}
            onChange={(event) => {
              setProtein(event.target.value);
              setSaved(false);
            }}
            suffix="g"
          />
          <Input
            label={t("manual.carbs")}
            name="manualCarbs"
            type="text"
            inputMode="decimal"
            value={carbs}
            onChange={(event) => {
              setCarbs(event.target.value);
              setSaved(false);
            }}
            suffix="g"
          />
          <Input
            label={t("manual.fat")}
            name="manualFat"
            type="text"
            inputMode="decimal"
            value={fat}
            onChange={(event) => {
              setFat(event.target.value);
              setSaved(false);
            }}
            suffix="g"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-[var(--radius-md)] bg-danger/10 p-3 text-sm text-danger">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="rounded-[var(--radius-md)] bg-success/10 p-3 text-sm text-success">
            {t("manual.saved")}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full justify-center">
          {t("manual.save")}
        </Button>
      </form>
    </section>
  );
}
