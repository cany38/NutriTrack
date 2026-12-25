"use client";

import { useEffect, useRef, useState } from "react";
import { parseBackupFile, type SnapshotSummary } from "@/lib/backup";
import { fetchLatestBackup, restoreBackupSnapshot } from "@/lib/backup-client";
import { restoreLocalData } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { Button } from "./ui";

/**
 * Offers disk restore and JSON backup file import on the welcome screen when
 * this device has no profiles yet.
 */
export function RestorePrompt() {
  const { t, dateTime } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [available, setAvailable] = useState<{ savedAt: string; summary: SnapshotSummary } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLatestBackup()
      .then((data) => {
        if (cancelled || !data || data.summary.profileCount === 0) return;
        setAvailable({ savedAt: data.snapshot.savedAt, summary: data.summary });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function restore() {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchLatestBackup();
      if (!data) throw new Error(t("gate.restore.unavailable"));
      restoreLocalData(data.snapshot.keys);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("gate.restore.failed"));
      setBusy(false);
    }
  }

  async function handleFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = parseBackupFile(await file.text());
      if (!parsed) throw new Error(t("backup.error.invalidFile"));
      await restoreBackupSnapshot(parsed);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("gate.restore.failed"));
      setBusy(false);
    }
  }

  const label = available ? dateTime(available.savedAt, { dateStyle: "medium", timeStyle: "short" }) : "";

  return (
    <div className="mt-5 border-t border-border pt-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        onChange={(event) => void handleFileChosen(event)}
      />
      {available && (
        <>
          <p className="text-xs text-text-tertiary">
            {t("gate.restore.found", {
              label,
              profiles: available.summary.profileCount,
              meals: available.summary.entryCount,
            })}
          </p>
          <Button type="button" variant="ghost" size="md" className="mt-3 w-full justify-center" onClick={() => void restore()} disabled={busy}>
            {busy ? t("gate.restore.restoring") : t("gate.restore.action")}
          </Button>
        </>
      )}
      <Button
        type="button"
        variant="ghost"
        size="md"
        className={available ? "mt-2 w-full justify-center" : "w-full justify-center"}
        onClick={() => fileInputRef.current?.click()}
        disabled={busy}
      >
        {t("backup.action.importFile")}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
