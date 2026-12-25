"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "./ui";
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
      if (notifyReminder(reminder)) markReminderSent(reminder.tag, today);
    }
  }, [todayPending, today, viewedDay]);

  return pending;
}

const ICONS: Record<Reminder["kind"], string> = {
  food: "M12 3v18M4.5 7.5h15M6 12h12M7.5 16.5h9",
  activity: "M13 3L5 14h6l-1 7 8-11h-6l1-7z",
  weighIn: "M12 6a3 3 0 100-6 3 3 0 000 6zm-8 15l3-11h10l3 11H4z",
};

const ACTION_LABELS: Record<Reminder["kind"], string> = {
  food: "Log food",
  weighIn: "Log weight",
  activity: "Log activity",
};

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
  day,
  onAction,
}: {
  reminders: readonly Reminder[];
  /** Viewed day, used to label the quick action. */
  day?: string;
  /** Jump to the form that fills the gap. The banner itself clears on save. */
  onAction?: (kind: Reminder["kind"]) => void;
}) {
  if (reminders.length === 0) return null;
  return (
    <div
      role="status"
      className="rounded-[var(--radius-md)] border border-warning/25 bg-warning/5 p-4"
    >
      <h3 className="text-sm font-semibold text-text-primary">
        {reminders.length === 1 ? "One log is missing" : `${reminders.length} logs are missing`}
      </h3>
      <ul className="mt-2 space-y-3">
        {reminders.map((reminder) => (
          <li key={reminder.tag} className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <svg
                className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d={ICONS[reminder.kind]} />
              </svg>
              <p className="text-xs leading-relaxed text-text-secondary">
                <span className="font-semibold text-text-primary">{reminder.title}.</span>{" "}
                {reminder.body}
              </p>
            </div>
            {onAction && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0"
                onClick={() => onAction(reminder.kind)}
                aria-label={day ? `${ACTION_LABELS[reminder.kind]} for ${day}` : ACTION_LABELS[reminder.kind]}
              >
                {ACTION_LABELS[reminder.kind]}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
