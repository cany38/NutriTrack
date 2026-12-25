import { useMemo, useSyncExternalStore } from "react";
import { currentTranslator } from "./i18n";

/**
 * Browser notifications for finished Gemini work. Meal analysis, recipes and
 * workouts all take long enough that people switch away while they wait, so the
 * result is announced once it lands.
 */

export type GeminiTaskKind = "meal" | "recipe" | "workout";

/** "unsupported" covers server rendering and browsers without the Notification API. */
export type NotificationPermissionState = "unsupported" | "default" | "granted" | "denied";

export interface GeminiNotification {
  title: string;
  body: string;
  tag: string;
}

const preferenceKey = "ht:notifications";
const reminderSentKey = "ht:reminders:sent";

export const TASK_LABELS: Record<GeminiTaskKind, { ready: string; failed: string }> = {
  get meal() {
    const { t } = currentTranslator();
    return { ready: t("notify.task.meal.ready"), failed: t("notify.task.meal.failed") };
  },
  get recipe() {
    const { t } = currentTranslator();
    return { ready: t("notify.task.recipe.ready"), failed: t("notify.task.recipe.failed") };
  },
  get workout() {
    const { t } = currentTranslator();
    return { ready: t("notify.task.workout.ready"), failed: t("notify.task.workout.failed") };
  },
};

export const FALLBACK_BODIES: Record<GeminiTaskKind, { ready: string; failed: string }> = {
  get meal() {
    const { t } = currentTranslator();
    return { ready: t("notify.body.meal.ready"), failed: t("notify.body.meal.failed") };
  },
  get recipe() {
    const { t } = currentTranslator();
    return { ready: t("notify.body.recipe.ready"), failed: t("notify.body.recipe.failed") };
  },
  get workout() {
    const { t } = currentTranslator();
    return { ready: t("notify.body.workout.ready"), failed: t("notify.body.workout.failed") };
  },
};

const MAX_BODY_LENGTH = 160;

export function buildGeminiNotification(input: {
  kind: GeminiTaskKind;
  ok: boolean;
  detail?: string;
}): GeminiNotification {
  const state = input.ok ? "ready" : "failed";
  const detail = input.detail?.trim();
  return {
    title: TASK_LABELS[input.kind][state],
    body: detail ? detail.slice(0, MAX_BODY_LENGTH) : FALLBACK_BODIES[input.kind][state],
    // One tag per task kind so a repeated run replaces its own stale notification
    // instead of stacking another card on top of it.
    tag: `nutritrack-${input.kind}`,
  };
}

/**
 * A notification is only worth sending when the user cannot already see the
 * result. While the tab is in front the panel itself is the feedback.
 */
export function shouldSendNotification(input: {
  enabled: boolean;
  permission: NotificationPermissionState;
  visibility: DocumentVisibilityState;
}): boolean {
  return input.enabled && input.permission === "granted" && input.visibility !== "visible";
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function supportsNotifications(): boolean {
  return isBrowser() && typeof Notification !== "undefined";
}

export function notificationPermission(): NotificationPermissionState {
  if (!supportsNotifications()) return "unsupported";
  const permission = Notification.permission;
  return permission === "granted" || permission === "denied" ? permission : "default";
}

type Listener = () => void;
const listeners = new Set<Listener>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isNotificationsEnabled(): boolean {
  if (!isBrowser()) return false;
  try {
    return localStorage.getItem(preferenceKey) === "on";
  } catch {
    return false;
  }
}

export function setNotificationsEnabled(enabled: boolean): void {
  if (!isBrowser()) return;
  try {
    if (enabled) localStorage.setItem(preferenceKey, "on");
    else localStorage.removeItem(preferenceKey);
  } catch {
    // A blocked storage write only costs the preference, never the Gemini result.
  }
  notifyListeners();
}

/**
 * The day each reminder tag was last notified about, so a tab left open across an
 * afternoon does not repeat itself. Survives a reload; a reset just costs one
 * duplicate nudge.
 */
export function reminderSentDays(): Record<string, string> {
  if (!isBrowser()) return {};
  try {
    const raw = localStorage.getItem(reminderSentKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export function markReminderSent(tag: string, day: string): void {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(reminderSentKey, JSON.stringify({ ...reminderSentDays(), [tag]: day }));
  } catch {
    // Losing the record only risks a repeated nudge, never a lost log.
  }
}

/**
 * Asks the browser for permission. Must run from a user gesture, so this is only
 * called from the settings toggle rather than from a finished request.
 */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (!supportsNotifications()) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  try {
    const result = await Notification.requestPermission();
    notifyListeners();
    return result === "granted" || result === "denied" ? result : "default";
  } catch {
    return notificationPermission();
  }
}

/**
 * Notifications that stay relevant only while their reason holds, keyed by tag so
 * they can be withdrawn later. Gemini results are not tracked here: by the time
 * one lands its reason is already spent.
 */
const withdrawable = new Map<string, Notification>();

function show(notification: GeminiNotification, track = false): boolean {
  try {
    const shown = new Notification(notification.title, {
      body: notification.body,
      tag: notification.tag,
      icon: "/logo.jpg",
    });
    shown.onclick = () => {
      window.focus();
      shown.close();
    };
    if (track) {
      shown.onclose = () => {
        if (withdrawable.get(notification.tag) === shown) withdrawable.delete(notification.tag);
      };
      withdrawable.set(notification.tag, shown);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Announces a finished Gemini task. Returns whether a notification was actually
 * shown so callers can stay silent without branching on the reason.
 */
export function notifyGeminiResult(input: {
  kind: GeminiTaskKind;
  ok: boolean;
  detail?: string;
}): boolean {
  if (!supportsNotifications()) return false;
  const allowed = shouldSendNotification({
    enabled: isNotificationsEnabled(),
    permission: notificationPermission(),
    visibility: document.visibilityState,
  });
  if (!allowed) return false;
  return show(buildGeminiNotification(input));
}

/**
 * Nudges the user about a log they have not filled in. Unlike a Gemini result
 * this is not tied to work the user started, so it is only sent while the tab is
 * in the background, where the in app card cannot be seen.
 */
export function notifyReminder(reminder: { title: string; body: string; tag: string }): boolean {
  if (!supportsNotifications()) return false;
  const allowed = shouldSendNotification({
    enabled: isNotificationsEnabled(),
    permission: notificationPermission(),
    visibility: document.visibilityState,
  });
  if (!allowed) return false;
  return show(reminder, true);
}

/** Pulls a reminder notification back once the log it asked for has landed. */
export function withdrawNotification(tag: string): void {
  const shown = withdrawable.get(tag);
  if (!shown) return;
  withdrawable.delete(tag);
  try {
    shown.close();
  } catch {
    // A browser that refuses to close it will expire the card on its own.
  }
}

/** Tags whose notification this session put on screen and has not withdrawn. */
export function shownNotificationTags(): string[] {
  return [...withdrawable.keys()];
}

/** Fired straight after the toggle is switched on, so the setting proves itself. */
export function sendNotificationPreview(): boolean {
  if (!supportsNotifications() || notificationPermission() !== "granted") return false;
  const { t } = currentTranslator();
  return show({
    title: t("notify.preview.title"),
    body: t("notify.preview.body"),
    tag: "nutritrack-preview",
  });
}

const getServerEnabledSnapshot = () => false;
const getServerPermissionSnapshot = (): NotificationPermissionState => "unsupported";

export function useNotificationsEnabled(): boolean {
  return useSyncExternalStore(subscribe, isNotificationsEnabled, getServerEnabledSnapshot);
}

export function useNotificationPermission(): NotificationPermissionState {
  const getSnapshot = useMemo(() => () => notificationPermission(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerPermissionSnapshot);
}
