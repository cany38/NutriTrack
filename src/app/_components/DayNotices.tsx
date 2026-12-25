"use client";

import type { ReactNode } from "react";
import type { ActivityCarryover, Profile } from "@/lib/storage";
import { getActivityCarryoverForDay } from "@/lib/activity";
import {
  calculateOveragePenaltyKcal,
  CALORIE_TOLERANCE_KCAL,
  distributePenalty,
  getFoodCarryoverForDay,
  mergeCarryovers,
  PENALTY_FLOOR_KCAL,
  type CalorieCarryoverInput,
  type CarryoverDistribution,
} from "@/lib/tracking";
import { useI18n } from "@/lib/i18n";
import { Button } from "./ui";

type Tone = "info" | "warning" | "danger" | "success" | "neutral";

const TONES: Record<Tone, { box: string; title: string; icon: string }> = {
  info: { box: "border-accent/25 bg-accent/[0.07]", title: "text-text-primary", icon: "text-accent" },
  warning: { box: "border-warning/25 bg-warning/[0.07]", title: "text-text-primary", icon: "text-warning" },
  danger: { box: "border-danger/30 bg-danger/[0.08]", title: "text-danger", icon: "text-danger" },
  success: { box: "border-success/25 bg-success/[0.07]", title: "text-text-primary", icon: "text-success" },
  neutral: { box: "border-border bg-surface", title: "text-text-primary", icon: "text-text-tertiary" },
};

const ICON_PATHS: Record<Tone, string> = {
  info: "M12 8.25h.01M11 11.5h1v4.75h1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  warning: "M12 9v4m0 3h.01M10.3 3.9L2.6 17.25A2 2 0 004.35 20.25h15.3a2 2 0 001.75-3L13.7 3.9a1.96 1.96 0 00-3.4 0z",
  danger: "M12 9v4m0 3h.01M10.3 3.9L2.6 17.25A2 2 0 004.35 20.25h15.3a2 2 0 001.75-3L13.7 3.9a1.96 1.96 0 00-3.4 0z",
  success: "M4.5 12.75l6 6 9-13.5",
  neutral: "M12 6v6l3.5 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
};

export function Notice({ tone, title, children, alert = false }: { tone: Tone; title?: string; children: ReactNode; alert?: boolean }) {
  const style = TONES[tone];
  return (
    <div role={alert ? "alert" : "status"} className={`flex gap-3 rounded-[var(--radius-lg)] border p-4 ${style.box}`}>
      <svg className={`mt-0.5 h-5 w-5 shrink-0 ${style.icon}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON_PATHS[tone]} />
      </svg>
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-text-secondary">
        {title && <h3 className={`mb-1 text-[15px] font-semibold leading-snug ${style.title}`}>{title}</h3>}
        {children}
      </div>
    </div>
  );
}

function ScheduleList({ rows, more }: { rows: Array<{ key: string; text: string }>; more: number }) {
  const { plural } = useI18n();
  return (
    <>
      <ul className="mt-2 space-y-1.5">
        {rows.map((row) => (
          <li key={row.key} className="flex gap-2 text-[13px] leading-snug text-text-tertiary">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-text-tertiary" aria-hidden="true" />
            <span>{row.text}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="mt-1.5 text-[13px] text-text-tertiary">{plural(more, "notice.moreDays.one", "notice.moreDays.other")}</p>}
    </>
  );
}

/**
 * Everything the penalty and balance engines say about the viewed day, in one
 * place under the summary: tolerance, new debt, carried debt, activity and step
 * balances, and the offer to carry a shortfall forward.
 */
export function DayNotices({
  profile,
  day,
  tomorrow,
  consumedKcal,
  targetKcal,
  baseTargetToday,
  percent,
  differenceKcal,
  isOver,
  isPenalized,
  isWithinTolerance,
  foodCarryovers,
  activityCarryovers,
  foodCarryoverKcal,
  activityCarryoverKcal,
  futureActivityPenalties,
  caffeineAllowanceKcal,
  caffeineAllowances,
  stepCarryover,
  carryOverOffer,
  onApplyCarryover,
  onDismissCarryover,
}: {
  profile: Profile;
  day: string;
  tomorrow: string;
  consumedKcal: number;
  targetKcal: number;
  baseTargetToday: number;
  percent: number;
  differenceKcal: number;
  isOver: boolean;
  isPenalized: boolean;
  isWithinTolerance: boolean;
  foodCarryovers: CalorieCarryoverInput[];
  activityCarryovers: ActivityCarryover[];
  foodCarryoverKcal: number;
  activityCarryoverKcal: number;
  futureActivityPenalties: CarryoverDistribution[];
  caffeineAllowanceKcal: number;
  caffeineAllowances: ReadonlyMap<string, number>;
  stepCarryover: number;
  /** kcal under target that may be moved to tomorrow, or null when no offer applies. */
  carryOverOffer: number | null;
  onApplyCarryover: () => void;
  onDismissCarryover: () => void;
}) {
  const { t, number, day: formatDay } = useI18n();
  const short = (value: string) => formatDay(value, { weekday: "short", month: "short", day: "numeric" });
  const kcal = (value: number) => number(Math.round(value));

  const notices: ReactNode[] = [];

  if (isWithinTolerance) {
    notices.push(
      <Notice key="tolerance" tone="neutral">
        {t(isOver ? "notice.tolerance.over" : "notice.tolerance.under", { kcal: kcal(differenceKcal), tolerance: CALORIE_TOLERANCE_KCAL })}
      </Notice>,
    );
  }

  if (isPenalized) {
    // New debt is scored against base plus bonuses, never against an already
    // penalized target. Otherwise normal eating on a 500 kcal day mints fresh
    // 1000 kcal debt forever.
    const foodBonus = foodCarryovers.filter((item) => item.forDay === day && item.adjustmentKcal > 0).reduce((sum, item) => sum + item.adjustmentKcal, 0);
    const activityBonus = activityCarryovers.filter((item) => item.forDay === day && item.adjustmentKcal > 0).reduce((sum, item) => sum + item.adjustmentKcal, 0);
    const unpenalizedTarget = Math.max(0, Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + foodBonus) + activityBonus) + caffeineAllowanceKcal;
    const penalty = calculateOveragePenaltyKcal(consumedKcal, unpenalizedTarget);
    if (penalty <= 0) {
      notices.push(
        <Notice key="penalty" tone="warning" title={t("notice.noNewDebt.title")}>
          {t("notice.noNewDebt.body", { percent, kcal: kcal(differenceKcal), target: kcal(targetKcal), base: kcal(unpenalizedTarget) })}
        </Notice>,
      );
    } else {
      const otherCarryovers = [...foodCarryovers.filter((item) => item.sourceDay !== day), ...activityCarryovers];
      const schedule = distributePenalty({ penaltyKcal: penalty, startDay: tomorrow, baseTarget: baseTargetToday, floor: PENALTY_FLOOR_KCAL, existing: otherCarryovers });
      if (schedule.length === 0) {
        notices.push(
          <Notice key="penalty" tone="warning" title={t("notice.noRoom.title")}>
            {t("notice.noRoom.body", { percent, kcal: kcal(differenceKcal) })}
          </Notice>,
        );
      } else {
        const single = schedule.length === 1;
        const dayTarget = (adjustment: number) => kcal(Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + adjustment));
        notices.push(
          <Notice key="penalty" tone="danger" alert title={t("notice.exceeded.title")}>
            <p>
              {t("notice.exceeded.body", { percent, kcal: kcal(differenceKcal), tolerance: CALORIE_TOLERANCE_KCAL, penalty: kcal(penalty), date: short(tomorrow) })}{" "}
              {single
                ? t("notice.exceeded.single", { penalty: kcal(penalty), target: dayTarget(schedule[0].adjustmentKcal) })
                : t("notice.exceeded.multi", { penalty: kcal(penalty), floor: PENALTY_FLOOR_KCAL, days: schedule.length })}
            </p>
            {!single && (
              <ScheduleList
                more={0}
                rows={schedule.map((item) => ({
                  key: item.forDay,
                  text: t("notice.exceeded.row", { date: short(item.forDay), kcal: kcal(Math.abs(item.adjustmentKcal)), target: dayTarget(item.adjustmentKcal) }),
                }))}
              />
            )}
            {single && baseTargetToday + schedule[0].adjustmentKcal < PENALTY_FLOOR_KCAL && (
              <p className="mt-1 text-[13px] text-text-tertiary">{t("notice.exceeded.floor", { floor: PENALTY_FLOOR_KCAL })}</p>
            )}
          </Notice>,
        );
      }
    }
  }

  if (foodCarryoverKcal !== 0) {
    const futureRows = foodCarryovers.filter((item) => item.forDay > day && item.adjustmentKcal < 0);
    const futurePenalties = mergeCarryovers([], futureRows);
    // One day can carry debt from several source days, so every source is named.
    const sourcesByDay = new Map<string, string[]>();
    for (const item of futureRows) {
      if (!item.sourceDay) continue;
      const seen = sourcesByDay.get(item.forDay) ?? [];
      if (!seen.includes(item.sourceDay)) seen.push(item.sourceDay);
      sourcesByDay.set(item.forDay, seen);
    }
    const dayTargetWithCarry = Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + foodCarryoverKcal + activityCarryoverKcal) + caffeineAllowanceKcal;
    notices.push(
      <Notice key="food-carry" tone={foodCarryoverKcal < 0 ? "danger" : "info"}>
        <p>
          {foodCarryoverKcal > 0
            ? t("notice.carry.bonus", { kcal: kcal(foodCarryoverKcal) })
            : t("notice.carry.penalty", { date: short(day), kcal: kcal(Math.abs(foodCarryoverKcal)), target: kcal(dayTargetWithCarry), base: kcal(baseTargetToday) })}
        </p>
        {futurePenalties.length > 0 && (
          <>
            <p className="mt-2 text-[13px] font-medium text-text-secondary">{t("notice.carry.remaining")}</p>
            <ScheduleList
              more={Math.max(0, futurePenalties.length - 5)}
              rows={futurePenalties.slice(0, 5).map((item) => {
                const target = Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + item.adjustmentKcal + getActivityCarryoverForDay(profile, item.forDay)) + (caffeineAllowances.get(item.forDay) ?? 0);
                const sources = [...(sourcesByDay.get(item.forDay) ?? [])].sort().map(short).join(", ");
                return {
                  key: item.forDay,
                  text: t(sources ? "notice.carry.rowFrom" : "notice.carry.row", { date: short(item.forDay), kcal: kcal(Math.abs(item.adjustmentKcal)), target: kcal(target), sources }),
                };
              })}
            />
          </>
        )}
      </Notice>,
    );
  }

  if (activityCarryoverKcal !== 0 || futureActivityPenalties.length > 0) {
    notices.push(
      <Notice key="activity" tone={activityCarryoverKcal > 0 ? "success" : activityCarryoverKcal < 0 ? "warning" : "neutral"}>
        {activityCarryoverKcal !== 0 && (
          <p>
            {t(activityCarryoverKcal > 0 ? "notice.activity.adds" : "notice.activity.removes", { kcal: kcal(Math.abs(activityCarryoverKcal)), target: kcal(targetKcal) })}
          </p>
        )}
        {futureActivityPenalties.length > 0 && (
          <>
            <p className={`text-[13px] font-medium text-text-secondary ${activityCarryoverKcal !== 0 ? "mt-2" : ""}`}>{t("notice.activity.remaining")}</p>
            <ScheduleList
              more={Math.max(0, futureActivityPenalties.length - 5)}
              rows={futureActivityPenalties.slice(0, 5).map((item) => ({
                key: item.forDay,
                text: t("notice.activity.row", {
                  date: short(item.forDay),
                  kcal: kcal(Math.abs(item.adjustmentKcal)),
                  target: kcal(Math.max(PENALTY_FLOOR_KCAL, baseTargetToday + getFoodCarryoverForDay(profile, item.forDay) + getActivityCarryoverForDay(profile, item.forDay))),
                }),
              }))}
            />
          </>
        )}
      </Notice>,
    );
  }

  if (stepCarryover !== 0) {
    notices.push(
      <Notice key="steps" tone={stepCarryover > 0 ? "warning" : "success"}>
        {t(stepCarryover > 0 ? "notice.steps.adds" : "notice.steps.removes", { steps: number(Math.abs(stepCarryover)) })}
      </Notice>,
    );
  }

  if (carryOverOffer !== null) {
    notices.push(
      <Notice key="offer" tone="info" title={t("notice.offer.title")}>
        <p>{t("notice.offer.body", { kcal: kcal(carryOverOffer) })}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="md" onClick={onApplyCarryover}>{t("notice.offer.accept", { kcal: kcal(carryOverOffer) })}</Button>
          <Button variant="ghost" size="md" onClick={onDismissCarryover}>{t("notice.offer.decline")}</Button>
        </div>
      </Notice>,
    );
  }

  if (notices.length === 0) return null;
  return <div className="space-y-3">{notices}</div>;
}
