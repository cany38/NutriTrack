"use client";

import { useEffect, useMemo, useState } from "react";
import { currentTranslator, useI18n, type Translator } from "@/lib/i18n";
import type { ActivityCheckIn, FoodEntry, Profile, WeightMeasurement } from "@/lib/storage";
import { getLatestMeasurement } from "@/lib/tracking";
import { activityPlanForLevel, isScheduledWorkoutDay } from "@/lib/activity";
import {
  pendingReminders,
  remindersToSend,
  remindersToWithdraw,
  type Reminder,
} from "@/lib/reminders";
import {
  markReminderSent,
  notifyReminder,
  reminderSentDays,
  shownNotificationTags,
  withdrawNotification,
} from "@/lib/notifications";

/**
 * The hour gates only matter as the day rolls on, so re-checking every five
 * minutes is enough to catch them without keeping a timer busy.
 */
const TICK_MS = 5 * 60 * 1000;

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Which logs are still missing right now, plus the notification side of the same
 * decision: send once per kind per day, and pull the card back as soon as the log
 * lands. The banner needs no withdrawal because it is derived state, so saving an
 * entry re-renders it away.
 */
export function useLogReminders(input: {
  profile: Profile;
  entries: readonly FoodEntry[];
  measurements: readonly WeightMeasurement[];
  activityCheckIns: readonly ActivityCheckIn[];
  /** Day being viewed. Banner follows it, notifications stay on today. */
  day?: string;
}): Reminder[] {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), TICK_MS);
    // A tab woken after hours would otherwise wait out a whole tick first.
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const today = todayISO();
  const { profile, entries, measurements, activityCheckIns } = input;
  const viewedDay = input.day ?? today;
  const activityPlan = activityPlanForLevel(profile.metrics.activityLevel, profile.activityPlan);

  const pendingForDay = (day: string) =>
    pendingReminders({
      today,
      day,
      hour: now.getHours(),
      loggedMealCount: entries.filter((entry) => entry.day === day).length,
      hasActivityCheckIn: activityCheckIns.some((checkIn) => checkIn.day === day),
      isWorkoutDay: isScheduledWorkoutDay(day, activityPlan),
      lastMeasurementDate: getLatestMeasurement([...measurements])?.date ?? null,
      hasMeasurementOnDay: measurements.some((measurement) => measurement.date === day),
    });

  const pending = useMemo(
    () => pendingForDay(viewedDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today, viewedDay, now, entries, measurements, activityCheckIns, profile],
  );

  const todayPending = useMemo(
    () => (viewedDay === today ? pending : pendingForDay(today)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today, viewedDay, pending, now, entries, measurements, activityCheckIns, profile],
  );

  useEffect(() => {
    if (viewedDay !== today) return;
    for (const tag of remindersToWithdraw({ pending: todayPending, shownTags: shownNotificationTags() })) {
      withdrawNotification(tag);
    }
    for (const reminder of remindersToSend({ pending: todayPending, sentDays: reminderSentDays(), today })) {
      if (notifyReminder({ ...reminder, ...reminderText(reminder, currentTranslator()) })) markReminderSent(reminder.tag, today);
    }
  }, [todayPending, today, viewedDay]);

  return pending;
}

/** The reminder in the interface language. The stored English copy stays for tests and logs. */
export function reminderText(reminder: Reminder, translator: Translator): { title: string; body: string } {
  const { t, day } = translator;
  const { isPastDay, isWorkoutDay, isFirstWeighIn } = reminder.variant;
  const date = day(reminder.variant.day, { weekday: "long", day: "numeric", month: "long" });
  if (reminder.kind === "food") {
    return {
      title: isPastDay ? t("reminder.food.titlePast", { date }) : t("reminder.food.title"),
      body: isPastDay ? t("reminder.food.bodyPast") : t("reminder.food.body"),
    };
  }
  if (reminder.kind === "weighIn") {
    return {
      title: isPastDay ? t("reminder.weighIn.titlePast", { date }) : t("reminder.weighIn.title"),
      body: isPastDay ? t("reminder.weighIn.bodyPast") : isFirstWeighIn ? t("reminder.weighIn.bodyFirst") : t("reminder.weighIn.body"),
    };
  }
  return {
    title: isPastDay ? t("reminder.activity.titlePast", { date }) : t("reminder.activity.title"),
    body: isWorkoutDay
      ? isPastDay ? t("reminder.activity.workoutPast") : t("reminder.activity.workout")
      : isPastDay ? t("reminder.activity.stepsPast") : t("reminder.activity.steps"),
  };
}

const ICONS: Record<Reminder["kind"], string> = {
  food: "M7.5 3.75v6a2.25 2.25 0 002.25 2.25V20.25M4.5 3.75v4.5a3 3 0 006 0v-4.5M17.25 3.75c1.5 0 2.25 1.5 2.25 3.75v5.25h-4.5V7.5c0-2.25.75-3.75 2.25-3.75zM17.25 12.75v7.5",
  activity: "M8.2 12.3c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4zM15.8 3.7c1.7 0 3.1 1.8 3.1 4s-1.4 4-3.1 4-3.1-1.8-3.1-4 1.4-4 3.1-4z",
  weighIn: "M5 20h14a2 2 0 002-2V8a5 5 0 00-5-5H8a5 5 0 00-5 5v10a2 2 0 002 2zM8 9a4 4 0 018 0M12 9l2-2",
};

const ACTION_KEYS = {
  food: "reminder.action.food",
  weighIn: "reminder.action.weighIn",
  activity: "reminder.action.activity",
} as const;

/**
 * Sits above the day's numbers rather than in a settings screen: a missing log is
 * only worth saying where the log is made.
 *
 * The card is derived state. It renders whatever `pendingReminders` returns for
 * the viewed day, so filling the gap re renders it away. Nothing here is stored,
 * dismissed, or kept, which keeps a past gap from turning into a lasting warning.
 */
export function LogReminderCard({
  reminders,
  onAction,
}: {
  reminders: readonly Reminder[];
  /** Viewed day; kept for callers, the wording already names it. */
  day?: string;
  /** Jump to the form that fills the gap. The banner itself clears on save. */
  onAction?: (kind: Reminder["kind"]) => void;
}) {
  const translator = useI18n();
  const { t, plural } = translator;
  if (reminders.length === 0) return null;
  return (
    <section role="status" aria-label={plural(reminders.length, "reminder.heading.one", "reminder.heading.other")} className="overflow-hidden rounded-[var(--radius-xl)] border border-warning/25 bg-warning/[0.06]">
      <ul className="divide-y divide-warning/15">
        {reminders.map((reminder) => {
          const text = reminderText(reminder, translator);
          const action = t(ACTION_KEYS[reminder.kind]);
          return (
            <li key={reminder.tag} className="flex items-center gap-3 p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning" aria-hidden="true">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <path d={ICONS[reminder.kind]} />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold leading-snug text-text-primary">{text.title}</p>
                <p className="mt-0.5 text-[13px] leading-snug text-text-secondary">{text.body}</p>
              </div>
              {onAction && (
                <button
                  type="button"
                  onClick={() => onAction(reminder.kind)}
                  aria-label={`${action}: ${text.title}`}
                  className="flex h-11 shrink-0 items-center rounded-full bg-warning/15 px-4 text-sm font-semibold text-warning outline-none transition-colors active:bg-warning/25 focus-visible:ring-2 focus-visible:ring-warning"
                >
                  {action}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}


