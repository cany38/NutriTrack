"use client";

import { useState } from "react";
import {
  requestNotificationPermission,
  sendNotificationPreview,
  setNotificationsEnabled,
  useNotificationPermission,
  useNotificationsEnabled,
} from "@/lib/notifications";
import { useI18n } from "@/lib/i18n";
import { Button, Card, CardHeader } from "./ui";

function BellIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
    </svg>
  );
}

export function NotificationSettings() {
  const { t } = useI18n();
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
    ? t("notify.status.unsupported")
    : blocked
      ? t("notify.status.blocked")
      : active
        ? t("notify.status.active")
        : t("notify.status.inactive");

  return (
    <Card className="rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden">
      <CardHeader
        title={t("notify.title")}
        description={t("notify.desc")}
        icon={<BellIcon className="h-4 w-4" />}
      />
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5">
        <div className="min-w-[220px] max-w-md">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${active ? "bg-success" : blocked || unsupported ? "bg-danger" : "bg-text-quaternary"}`}
            />
            <p className="text-xs font-semibold text-text-primary">
              {active ? t("notify.status.on") : t("notify.status.off")}
            </p>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-text-tertiary">{status}</p>
          <p className="mt-2 text-xs leading-relaxed text-text-quaternary">
            {t("notify.privacyNote")}
          </p>
        </div>
        <Button
          type="button"
          variant={active ? "secondary" : "primary"}
          size="md"
          onClick={toggle}
          disabled={busy || unsupported || (blocked && !active)}
          aria-pressed={active}
          className="w-full sm:w-auto min-w-[150px] justify-center"
        >
          <BellIcon className="h-4 w-4 mr-1.5" />
          {busy ? t("notify.action.asking") : active ? t("notify.action.turnOff") : t("notify.action.turnOn")}
        </Button>
      </div>
    </Card>
  );
}
