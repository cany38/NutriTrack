"use client";

import type { DeficitTaper } from "@/lib/adaptive";
import { TAPER_GRACE_WEEKS } from "@/lib/adaptive";
import { formatGrams } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { getMacroProgress } from "./MacroTile";

export interface MacroTargets {
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MacroTotals {
  protein: number;
  carbs: number;
  fat: number;
}

const MACROS: Array<{ key: keyof MacroTotals; target: keyof MacroTargets; label: MessageKey; color: string }> = [
  { key: "protein", target: "proteinG", label: "macro.protein", color: "var(--macro-protein)" },
  { key: "carbs", target: "carbsG", label: "macro.carbs", color: "var(--macro-carbs)" },
  { key: "fat", target: "fatG", label: "macro.fat", color: "var(--macro-fat)" },
];

/**
 * The day's balance in one block: calories first and largest, the three macros
 * as a row underneath, so the whole picture fits above the fold on a phone.
 */
export function DaySummary({
  consumedKcal,
  targetKcal,
  differenceKcal,
  isOver,
  isPenalized,
  percent,
  caffeineAllowanceKcal,
  taper,
  showTaper,
  totals,
  targets,
}: {
  consumedKcal: number;
  targetKcal: number;
  differenceKcal: number;
  isOver: boolean;
  isPenalized: boolean;
  percent: number;
  caffeineAllowanceKcal: number;
  taper: DeficitTaper;
  showTaper: boolean;
  totals: MacroTotals;
  targets: MacroTargets;
}) {
  const { t, number, day } = useI18n();
  const fill = Math.min(Math.max(percent, 0), 100);
  const tone = isPenalized ? "var(--danger)" : isOver ? "var(--warning)" : "var(--accent)";

  const taperParts: string[] = [];
  if (showTaper) {
    taperParts.push(t("taper.week", { week: taper.weeksInDeficit }));
    if (taper.phaseStartDay) taperParts.push(t("taper.since", { date: day(taper.phaseStartDay, { month: "short", day: "numeric" }) }));
    if (taper.addedBackKcal > 0) taperParts.push(t("taper.addedBack", { kcal: taper.addedBackKcal }));
    taperParts.push(
      taper.atFloor
        ? t("taper.holds")
        : taper.nextIncreaseKcal > 0
          ? t("taper.next", { kcal: taper.nextIncreaseKcal })
          : t("taper.risesFrom", { week: TAPER_GRACE_WEEKS + 1 }),
    );
  }

  return (
    <section
      aria-label={t("summary.label")}
      className={`rounded-[var(--radius-xl)] border p-5 ${isPenalized ? "border-danger/35 bg-danger/[0.06]" : "border-border bg-surface"}`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-text-secondary">{t("summary.calories")}</h2>
        <p className="text-sm font-semibold" style={{ color: tone }}>
          {isOver
            ? t("summary.over", { kcal: number(Math.round(differenceKcal)) })
            : t("summary.left", { kcal: number(Math.round(differenceKcal)) })}
        </p>
      </div>

      <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-5xl font-bold tracking-tight text-text-primary tabular-nums">{number(Math.round(consumedKcal))}</span>
        <span className="font-mono text-base text-text-tertiary tabular-nums">{t("summary.ofTarget", { kcal: number(Math.round(targetKcal)) })}</span>
      </p>

      <div
        className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-surface-overlay"
        role="progressbar"
        aria-label={t("summary.progressLabel")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={fill}
      >
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${fill}%`, backgroundColor: tone }} />
      </div>
      <div className="mt-2 flex justify-between gap-3 text-[13px] text-text-tertiary">
        <span>{t("summary.consumedPercent", { percent })}</span>
        {caffeineAllowanceKcal > 0 && (
          <span className="text-warning" title={t("summary.caffeineHint")}>
            {t("summary.caffeine", { kcal: caffeineAllowanceKcal })}
          </span>
        )}
      </div>
      {taperParts.length > 0 && <p className="mt-2 text-[13px] leading-snug text-text-tertiary">{taperParts.join(" · ")}</p>}

      <ul className="mt-5 grid grid-cols-3 gap-3 border-t border-border pt-4">
        {MACROS.map((macro) => {
          const consumed = totals[macro.key];
          const target = targets[macro.target];
          const progress = getMacroProgress(consumed, target);
          const color = progress.isOver ? "var(--danger)" : macro.color;
          return (
            <li key={macro.key} className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                <span className="truncate text-[13px] font-medium text-text-secondary">{t(macro.label)}</span>
              </div>
              <p className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap font-mono leading-none tabular-nums">
                <span className="text-xl font-bold text-text-primary">{formatGrams(consumed)}</span>
                <span className="text-xs text-text-tertiary">/{formatGrams(target)} g</span>
              </p>
              <p className={`mt-1 truncate text-xs tabular-nums ${progress.isOver ? "font-semibold text-danger" : "text-text-tertiary"}`}>
                {progress.isOver
                  ? t("macro.over", { grams: formatGrams(Math.abs(progress.remaining)) })
                  : t("macro.left", { grams: formatGrams(progress.remaining) })}
              </p>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-overlay"
                role="progressbar"
                aria-label={t("macro.progressLabel", { name: t(macro.label) })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress.fillPercent}
              >
                <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${progress.fillPercent}%`, backgroundColor: color }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
