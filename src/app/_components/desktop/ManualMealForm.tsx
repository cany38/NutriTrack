"use client";

import { useState } from "react";
import { addEntry } from "@/lib/storage";
import { buildManualEntry } from "@/lib/manual-meal";
import { Button, Card, CardHeader, Input } from "./ui";

function parseNumber(raw: string): number {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return 0;
  return Number(normalized);
}

/** Desktop form for logging a meal from numbers the user already knows. */
export function ManualMealForm({ profileId, day }: { profileId: string; day: string }) {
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
      setError(result.error === "manual.error.name" ? "Enter a meal name." : result.error === "manual.error.calories" ? "Enter calories as a positive number." : "Protein, carbs and fat must be zero or positive numbers.");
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
      setError("Could not save this meal on the device. Please try again.");
    }
  }

  return (
    <div data-testid="manual-meal-form" className="mt-4">
      <Card className="overflow-hidden">
        <CardHeader title="Add manually" description="Enter a meal and its macros yourself. No Gemini key needed." />
        <form onSubmit={submit} className="space-y-3 p-5">
          <Input
            label="Meal name"
            name="manualMealName"
            value={name}
            onChange={(event) => { setName(event.target.value); setSaved(false); }}
            placeholder="For example, lentil soup"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Calories" name="manualCalories" inputMode="decimal" value={calories} onChange={(event) => { setCalories(event.target.value); setSaved(false); }} suffix="kcal" />
            <Input label="Protein" name="manualProtein" inputMode="decimal" value={protein} onChange={(event) => { setProtein(event.target.value); setSaved(false); }} suffix="g" />
            <Input label="Carbs" name="manualCarbs" inputMode="decimal" value={carbs} onChange={(event) => { setCarbs(event.target.value); setSaved(false); }} suffix="g" />
            <Input label="Fat" name="manualFat" inputMode="decimal" value={fat} onChange={(event) => { setFat(event.target.value); setSaved(false); }} suffix="g" />
          </div>
          {error && (
            <p role="alert" className="rounded-[var(--radius-md)] border border-danger/20 bg-danger-bg p-3 text-xs font-medium text-danger">
              {error}
            </p>
          )}
          {saved && (
            <p role="status" className="rounded-[var(--radius-md)] border border-success/20 bg-success-bg p-3 text-xs font-medium text-success">
              Meal saved.
            </p>
          )}
          <Button type="submit" size="md" className="w-full justify-center">
            Save meal
          </Button>
        </form>
      </Card>
    </div>
  );
}
