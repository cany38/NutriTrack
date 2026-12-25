import { describe, expect, it } from "vitest";
import {
  ACTIVITY_REMINDER_HOUR,
  FOOD_REMINDER_HOUR,
  WEIGH_IN_REMINDER_HOUR,
  pendingReminders,
  remindersToSend,
  remindersToWithdraw,
  type Reminder,
  type ReminderInput,
} from "./reminders";

function baseInput(overrides: Partial<ReminderInput> = {}): ReminderInput {
  return {
    today: "2026-08-30",
    hour: 21,
    loggedMealCount: 2,
    hasActivityCheckIn: true,
    isWorkoutDay: false,
    lastMeasurementDate: "2026-08-30",
    ...overrides,
  };
}

function kinds(input: Partial<ReminderInput>): string[] {
  return pendingReminders(baseInput(input)).map((reminder) => reminder.kind);
}

describe("pendingReminders", () => {
  it("stays quiet when every log is up to date", () => {
    expect(pendingReminders(baseInput())).toEqual([]);
  });

  it("waits out the morning before calling an empty food log a miss", () => {
    expect(kinds({ loggedMealCount: 0, hour: FOOD_REMINDER_HOUR - 1 })).not.toContain("food");
    expect(kinds({ loggedMealCount: 0, hour: FOOD_REMINDER_HOUR })).toContain("food");
  });

  it("clears the food reminder as soon as a meal is logged", () => {
    expect(kinds({ loggedMealCount: 0 })).toContain("food");
    expect(kinds({ loggedMealCount: 1 })).not.toContain("food");
  });

  it("only asks for the daily check in once the day is mostly done", () => {
    expect(kinds({ hasActivityCheckIn: false, hour: ACTIVITY_REMINDER_HOUR - 1 })).not.toContain("activity");
    expect(kinds({ hasActivityCheckIn: false, hour: ACTIVITY_REMINDER_HOUR })).toContain("activity");
    expect(kinds({ hasActivityCheckIn: true, hour: 23 })).not.toContain("activity");
  });

  it("mentions the workout only on a scheduled workout day", () => {
    const workoutDay = pendingReminders(baseInput({ hasActivityCheckIn: false, isWorkoutDay: true }))
      .find((reminder) => reminder.kind === "activity");
    const restDay = pendingReminders(baseInput({ hasActivityCheckIn: false, isWorkoutDay: false }))
      .find((reminder) => reminder.kind === "activity");
    expect(workoutDay?.body).toContain("steps and workout");
    expect(restDay?.body).toContain("steps");
    expect(restDay?.body).not.toContain("workout");
  });

  it("asks for a weight entry every day it is missing", () => {
    expect(kinds({ lastMeasurementDate: "2026-08-29" })).toContain("weighIn");
    expect(kinds({ lastMeasurementDate: "2026-08-30" })).not.toContain("weighIn");
  });

  it("waits out the early hours before asking for the weight", () => {
    expect(kinds({ lastMeasurementDate: "2026-08-29", hour: WEIGH_IN_REMINDER_HOUR - 1 })).not.toContain("weighIn");
    expect(kinds({ lastMeasurementDate: "2026-08-29", hour: WEIGH_IN_REMINDER_HOUR })).toContain("weighIn");
  });

  it("asks for a first weigh in when none exists", () => {
    const reminder = pendingReminders(baseInput({ lastMeasurementDate: null })).find(
      (item) => item.kind === "weighIn",
    );
    expect(reminder?.body).toContain("first weight check in");
  });

  it("reports every missing log at once", () => {
    expect(
      kinds({ loggedMealCount: 0, hasActivityCheckIn: false, lastMeasurementDate: "2026-08-01" }),
    ).toEqual(["food", "weighIn", "activity"]);
  });

  it("gives each kind its own tag so cards replace rather than stack", () => {
    const tags = pendingReminders(
      baseInput({ loggedMealCount: 0, hasActivityCheckIn: false, lastMeasurementDate: null }),
    ).map((reminder) => reminder.tag);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it("stays quiet on future days", () => {
    expect(
      pendingReminders(
        baseInput({ day: "2026-08-31", loggedMealCount: 0, hasActivityCheckIn: false, lastMeasurementDate: null, hour: 23 }),
      ),
    ).toEqual([]);
  });

  it("warns for a past day even before the hour gates", () => {
    const kinds = pendingReminders(
      baseInput({ day: "2026-08-29", today: "2026-08-30", hour: 0, loggedMealCount: 0, hasActivityCheckIn: false, lastMeasurementDate: "2026-08-30", hasMeasurementOnDay: false }),
    ).map((reminder) => reminder.kind);
    expect(kinds).toEqual(["food", "weighIn", "activity"]);
  });

  it("checks the viewed day rather than today for past days", () => {
    expect(
      pendingReminders(
        baseInput({ day: "2026-08-29", today: "2026-08-30", hour: 23, loggedMealCount: 1, hasActivityCheckIn: true, lastMeasurementDate: "2026-08-29", hasMeasurementOnDay: true }),
      ),
    ).toEqual([]);
  });

  it("names the past day in the title", () => {
    const food = pendingReminders(
      baseInput({ day: "2026-08-29", today: "2026-08-30", hour: 23, loggedMealCount: 0 }),
    ).find((reminder) => reminder.kind === "food");
    expect(food?.title).toContain("2026-08-29");
  });

  it("clears the past weigh in warning once that day weight is logged", () => {
    const missing = pendingReminders(
      baseInput({
        day: "2026-09-04",
        today: "2026-09-05",
        hour: 12,
        loggedMealCount: 2,
        hasActivityCheckIn: true,
        lastMeasurementDate: "2026-09-03",
        hasMeasurementOnDay: false,
      }),
    ).map((reminder) => reminder.kind);
    expect(missing).toContain("weighIn");

    const filled = pendingReminders(
      baseInput({
        day: "2026-09-04",
        today: "2026-09-05",
        hour: 12,
        loggedMealCount: 2,
        hasActivityCheckIn: true,
        lastMeasurementDate: "2026-09-04",
        hasMeasurementOnDay: true,
      }),
    ).map((reminder) => reminder.kind);
    expect(filled).not.toContain("weighIn");
    expect(filled).toEqual([]);
  });
});

describe("remindersToSend", () => {
  const pending: Reminder[] = pendingReminders(
    baseInput({ loggedMealCount: 0, hasActivityCheckIn: false }),
  );

  it("sends each kind once per day", () => {
    expect(remindersToSend({ pending, sentDays: {}, today: "2026-08-30" })).toHaveLength(2);
    expect(
      remindersToSend({
        pending,
        sentDays: Object.fromEntries(pending.map((r) => [r.tag, "2026-08-30"])),
        today: "2026-08-30",
      }),
    ).toEqual([]);
  });

  it("sends again on the next day", () => {
    const sentDays = Object.fromEntries(pending.map((r) => [r.tag, "2026-08-29"]));
    expect(remindersToSend({ pending, sentDays, today: "2026-08-30" })).toHaveLength(2);
  });
});

describe("remindersToWithdraw", () => {
  it("withdraws a notification once its log lands", () => {
    const pending = pendingReminders(baseInput({ hasActivityCheckIn: false }));
    expect(
      remindersToWithdraw({
        pending,
        shownTags: ["nutritrack-reminder-food", "nutritrack-reminder-activity"],
      }),
    ).toEqual(["nutritrack-reminder-food"]);
  });

  it("keeps a notification whose reminder still stands", () => {
    const pending = pendingReminders(baseInput({ loggedMealCount: 0 }));
    expect(remindersToWithdraw({ pending, shownTags: ["nutritrack-reminder-food"] })).toEqual([]);
  });
});
