"use client";

import { useI18n } from "@/lib/i18n";
import { ArrowLeftIcon, ArrowRightIcon } from "./ui";

export function shiftDayISO(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + delta);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Opens the system picker where the browser allows it; otherwise the click opens it natively. */
function showPicker(input: HTMLInputElement): boolean {
  try {
    if (typeof input.showPicker !== "function") return false;
    input.showPicker();
    return true;
  } catch {
    return false;
  }
}

/**
 * The day every number on the screen belongs to. Large arrows for stepping a
 * day at a time, the date itself opens the system date picker.
 */
export function DayNavigator({ day, today, onChange }: { day: string; today: string; onChange: (day: string) => void }) {
  const { t, day: formatDay } = useI18n();
  const isToday = day === today;
  const relative = isToday
    ? t("day.today")
    : day === shiftDayISO(today, -1)
      ? t("day.yesterday")
      : day === shiftDayISO(today, 1)
        ? t("day.tomorrow")
        : formatDay(day, { weekday: "long" });

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(shiftDayISO(day, -1))}
        aria-label={t("day.previous")}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary outline-none transition-colors active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
      >
        <ArrowLeftIcon className="h-5 w-5" />
      </button>

      <label className="relative flex min-h-12 flex-1 cursor-pointer flex-col items-center justify-center rounded-[var(--radius-lg)] border border-border bg-surface px-3 py-1.5 text-center transition-colors active:bg-surface-overlay focus-within:ring-2 focus-within:ring-accent">
        <span className="text-[15px] font-semibold leading-tight text-text-primary">{relative}</span>
        <span className="text-[13px] leading-tight text-text-tertiary">{formatDay(day, { day: "numeric", month: "long", year: "numeric" })}</span>
        <input
          type="date"
          value={day}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          onClick={(event) => {
            if (showPicker(event.currentTarget)) event.preventDefault();
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          aria-label={t("day.pick")}
        />
      </label>

      <button
        type="button"
        onClick={() => onChange(shiftDayISO(day, 1))}
        aria-label={t("day.next")}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary outline-none transition-colors active:bg-surface-overlay focus-visible:ring-2 focus-visible:ring-accent"
      >
        <ArrowRightIcon className="h-5 w-5" />
      </button>

      {!isToday && (
        <button
          type="button"
          onClick={() => onChange(today)}
          className="flex h-12 shrink-0 items-center rounded-full bg-accent-muted px-4 text-sm font-semibold text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {t("day.backToToday")}
        </button>
      )}
    </div>
  );
}
