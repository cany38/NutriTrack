/**
 * Reminders for the logs the plan depends on. A day with no food entry is not
 * just a gap in a chart: the adaptive TDEE blend, the deficit week counter and
 * the penalty carryover all read intake per day, so an unlogged day quietly
 * degrades every number the app shows.
 *
 * These are deliberately quiet. Each one waits until the hour when a miss is
 * real rather than early, fires at most once a day, and clears itself the moment
 * the log lands.
 */

export type ReminderKind = "food" | "activity" | "weighIn";

export interface Reminder {
  kind: ReminderKind;
  title: string;
  body: string;
  /** Stable per kind, so a repeat replaces its own card instead of stacking. */
  tag: string;
  /** What picked the wording, so the interface can say the same thing in its own language. */
  variant: ReminderVariant;
}

export interface ReminderVariant {
  day: string;
  isPastDay: boolean;
  isWorkoutDay: boolean;
  isFirstWeighIn: boolean;
}

/**
 * Before this hour an empty food log usually means the day has not happened yet,
 * not that it was missed.
 */
export const FOOD_REMINDER_HOUR = 13;

/** Steps and workouts are only knowable once the day is mostly done. */
export const ACTIVITY_REMINDER_HOUR = 20;

/** A weigh in belongs to the morning, so the reminder waits out the early hours. */
export const WEIGH_IN_REMINDER_HOUR = 8;

export interface ReminderInput {
  today: string;
  /** Day being viewed. Defaults to today. Future days never warn. */
  day?: string;
  /** Local hour, 0 to 23. Only gates today; past days are already decided. */
  hour: number;
  /** Meals logged for the viewed day. */
  loggedMealCount: number;
  hasActivityCheckIn: boolean;
  /** Whether the plan schedules a workout for the viewed day. */
  isWorkoutDay: boolean;
  lastMeasurementDate: string | null;
  /** Weight entry exactly on the viewed day. Falls back to lastMeasurementDate. */
  hasMeasurementOnDay?: boolean;
}

function tagFor(kind: ReminderKind): string {
  return `nutritrack-reminder-${kind}`;
}

export function pendingReminders(input: ReminderInput): Reminder[] {
  const reminders: Reminder[] = [];
  const viewedDay = input.day ?? input.today;
  if (viewedDay > input.today) return reminders;
  const isPastDay = viewedDay < input.today;
  const hasWeightOnDay =
    input.hasMeasurementOnDay ?? input.lastMeasurementDate === viewedDay;
  const variant: ReminderVariant = {
    day: viewedDay,
    isPastDay,
    isWorkoutDay: input.isWorkoutDay,
    isFirstWeighIn: !input.lastMeasurementDate,
  };

  if (input.loggedMealCount === 0 && (isPastDay || input.hour >= FOOD_REMINDER_HOUR)) {
    reminders.push({
      kind: "food",
      title: isPastDay ? `No meals logged on ${viewedDay}` : "No meals logged today",
      body: isPastDay
        ? "Add what was eaten so the target for that day and the TDEE estimate stay accurate."
        : "Log what you have eaten so today's target and your TDEE estimate stay accurate.",
      tag: tagFor("food"),
      variant,
    });
  }

  if (!hasWeightOnDay && (isPastDay || input.hour >= WEIGH_IN_REMINDER_HOUR)) {
    reminders.push({
      kind: "weighIn",
      title: isPastDay ? `No weight logged on ${viewedDay}` : "No weight logged today",
      body: isPastDay
        ? "Add that morning weight so the trend and the adaptive target stay honest."
        : input.lastMeasurementDate
          ? "Log this morning's weight so your trend and the adaptive target stay honest."
          : "Add your first weight check in to unlock the trend and the adaptive target.",
      tag: tagFor("weighIn"),
      variant,
    });
  }

  if (!input.hasActivityCheckIn && (isPastDay || input.hour >= ACTIVITY_REMINDER_HOUR)) {
    reminders.push({
      kind: "activity",
      title: isPastDay ? `No daily check in on ${viewedDay}` : "No daily check in yet",
      body: input.isWorkoutDay
        ? isPastDay
          ? "Add the steps and workout for that day so the target reflects what was actually burned."
          : "Add today's steps and workout so tomorrow's target reflects what you actually burned."
        : isPastDay
          ? "Add the steps for that day so the target reflects what was actually burned."
          : "Add today's steps so tomorrow's target reflects what you actually burned.",
      tag: tagFor("activity"),
      variant,
    });
  }

  return reminders;
}

/**
 * Which pending reminders still owe a notification today. The banner is always
 * live, but the notification is a one shot per kind per day so a tab left open
 * never turns into a stream of them.
 */
export function remindersToSend(input: {
  pending: readonly Reminder[];
  sentDays: Readonly<Record<string, string>>;
  today: string;
}): Reminder[] {
  return input.pending.filter((reminder) => input.sentDays[reminder.tag] !== input.today);
}

/**
 * Tags whose notification is on screen but whose reminder no longer applies, so
 * the caller can withdraw them. Doing the log is what dismisses the card.
 */
export function remindersToWithdraw(input: {
  pending: readonly Reminder[];
  shownTags: readonly string[];
}): string[] {
  const live = new Set(input.pending.map((reminder) => reminder.tag));
  return input.shownTags.filter((tag) => !live.has(tag));
}
