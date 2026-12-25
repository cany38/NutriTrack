"use client";

import { useEffect, useRef, useState } from "react";
import { parseBackupFile, type SnapshotSummary } from "@/lib/backup";
import { fetchLatestBackup, restoreBackupSnapshot } from "@/lib/backup-client";
import { restoreLocalData } from "@/lib/storage";
import { Button } from "./ui";

/**
 * Offers disk restore and JSON backup file import on the welcome screen when
 * this device has no profiles yet.
 */
export function RestorePrompt() {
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
      if (!data) throw new Error("The backup is no longer available.");
      restoreLocalData(data.snapshot.keys);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Restore failed.");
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
      if (!parsed) throw new Error("That file is not a valid NutriTrack backup JSON.");
      await restoreBackupSnapshot(parsed);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import backup file.");
      setBusy(false);
    }
  }

  const label = available
    ? (() => {
        const when = new Date(available.savedAt);
        return Number.isNaN(when.valueOf())
          ? available.savedAt
          : when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
      })()
    : null;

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
          <p className="text-[11px] text-text-tertiary">
            A backup from {label} was found in the app data folder, holding {available.summary.profileCount} profiles and {available.summary.entryCount} meals.
          </p>
          <Button type="button" variant="ghost" size="sm" className="mt-3 w-full" onClick={() => void restore()} disabled={busy}>
            {busy ? "Restoring..." : "Restore from backup"}
          </Button>
        </>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={available ? "mt-2 w-full" : "w-full"}
        onClick={() => fileInputRef.current?.click()}
        disabled={busy}
      >
        {busy ? "Importing..." : "Import backup file"}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-[11px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
