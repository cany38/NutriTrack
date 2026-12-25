"use client";

import { useState } from "react";
import {
  requestNotificationPermission,
  sendNotificationPreview,
  setNotificationsEnabled,
  useNotificationPermission,
  useNotificationsEnabled,
} from "@/lib/notifications";
import { Button, Card, CardHeader } from "./ui";

function BellIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
    </svg>
  );
}

export function NotificationSettings() {
  const enabled = useNotificationsEnabled();
  const permission = useNotificationPermission();
  const [busy, setBusy] = useState(false);

  const unsupported = permission === "unsupported";
  const blocked = permission === "denied";
  const active = enabled && permission === "granted";

  async function toggle() {
    if (active) {
      setNotificationsEnabled(false);
      return;
    }
    setBusy(true);
    try {
      const result = await requestNotificationPermission();
      if (result === "granted") {
        setNotificationsEnabled(true);
        sendNotificationPreview();
      }
    } finally {
      setBusy(false);
    }
  }

  const status = unsupported
    ? "This browser does not support notifications."
    : blocked
      ? "Blocked in your browser. Allow notifications for this site in the address bar, then switch this back on."
      : active
        ? "On. You will be notified when a Gemini result finishes, and once a day about a log you have not filled in."
        : "Off. Results appear in the app only.";

  return (
    <Card className="fade-up overflow-hidden" style={{ animationDelay: "200ms" }}>
      <CardHeader
        title="Notifications"
        description="Get told when a Gemini result is ready, or when a day's log is still missing, while you are on another tab."
        icon={<BellIcon className="h-4 w-4" />}
      />
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-[220px] max-w-md">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${active ? "bg-success" : blocked || unsupported ? "bg-danger" : "bg-text-quaternary"}`}
            />
            <p className="text-xs font-semibold text-text-primary">{active ? "Notifications on" : "Notifications off"}</p>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-text-tertiary">{status}</p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-text-quaternary">
            Nothing is sent while this tab is in front, because the app already says it on screen. Reminders need
            NutriTrack open in a background tab, since there is no server sending them. Meal photos and descriptions
            still go only to Gemini; the notification itself never leaves your device.
          </p>
        </div>
        <Button
          type="button"
          variant={active ? "secondary" : "primary"}
          size="md"
          onClick={toggle}
          disabled={busy || unsupported || (blocked && !active)}
          aria-pressed={active}
          className="min-w-[150px]"
        >
          <BellIcon className="h-4 w-4" />
          {busy ? "Asking..." : active ? "Turn off" : "Turn on"}
        </Button>
      </div>
    </Card>
  );
}
