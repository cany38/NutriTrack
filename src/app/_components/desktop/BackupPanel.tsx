"use client";

import { useEffect, useRef, useState } from "react";
import {
  backupExportFileName,
  parseBackupFile,
  summarizeSnapshot,
  type BackupSnapshot,
  type SnapshotSummary,
} from "@/lib/backup";
import {
  BackupConflictError,
  buildExportSnapshot,
  fetchLatestBackup,
  postBackup,
  restoreBackupSnapshot,
} from "@/lib/backup-client";
import { restoreLocalData } from "@/lib/storage";
import { Button, Card, CardHeader, ConfirmDialog } from "./ui";

function ArchiveIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 7.5h16.5v11.25a1.5 1.5 0 01-1.5 1.5H5.25a1.5 1.5 0 01-1.5-1.5V7.5zM2.25 4.5h19.5v3H2.25v-3zM9.75 11.25h4.5" />
    </svg>
  );
}

function formatWhen(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.valueOf())) return iso;
  return parsed.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function describe(summary: SnapshotSummary): string {
  const base = `${summary.profileCount} profiles, ${summary.entryCount} meals, ${summary.measurementCount} measurements`;
  return summary.imageCount ? `${base}, ${summary.imageCount} photos` : base;
}

interface PanelState {
  savedAt: string;
  summary: SnapshotSummary;
  historyCount: number;
}

export function BackupPanel() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [latest, setLatest] = useState<PanelState | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingRestore, setConfirmingRestore] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ snapshot: BackupSnapshot; summary: SnapshotSummary } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [confirmingOverwrite, setConfirmingOverwrite] = useState(false);

  // Read what is already on disk so the panel opens showing the real state.
  useEffect(() => {
    let cancelled = false;
    fetchLatestBackup()
      .then((data) => {
        if (cancelled || !data) return;
        setLatest({ savedAt: data.snapshot.savedAt, summary: data.summary, historyCount: data.history.length });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function backupNow(force = false) {
    setConfirmingOverwrite(false);
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const result = await postBackup(force);
      setConflict(false);
      setLatest((current) => ({ savedAt: result.savedAt, summary: result.summary, historyCount: current?.historyCount ?? 0 }));
      setStatus(`Backed up ${describe(result.summary)}.`);
    } catch (cause) {
      setConflict(cause instanceof BackupConflictError);
      setError(cause instanceof Error ? cause.message : "Backup failed.");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    setConfirmingRestore(false);
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const data = await fetchLatestBackup();
      if (!data) throw new Error("No backup available to restore.");
      const count = restoreLocalData(data.snapshot.keys);
      setStatus(`Restored ${count} keys from ${formatWhen(data.snapshot.savedAt)}. Reloading.`);
      window.setTimeout(() => window.location.reload(), 800);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Restore failed.");
      setBusy(false);
    }
  }

  async function exportFile() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const snapshot = await buildExportSnapshot(true);
      const summary = summarizeSnapshot(snapshot);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = backupExportFileName(snapshot.savedAt);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Exported ${describe(summary)} to a JSON file.`);
    } catch {
      setError("Could not export backup file.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setStatus(null);
    try {
      const text = await file.text();
      const parsed = parseBackupFile(text);
      if (!parsed) {
        setError("That file is not a valid NutriTrack backup JSON.");
        return;
      }
      setPendingImport({ snapshot: parsed, summary: summarizeSnapshot(parsed) });
    } catch {
      setError("That file could not be read.");
    }
  }

  async function confirmImport() {
    if (!pendingImport) return;
    const { snapshot } = pendingImport;
    setPendingImport(null);
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const result = await restoreBackupSnapshot(snapshot);
      setStatus(`Restored ${result.keys} keys${result.images > 0 ? ` and ${result.images} photos` : ""} from ${formatWhen(snapshot.savedAt)}. Reloading.`);
      window.setTimeout(() => window.location.reload(), 800);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Restore failed.");
      setBusy(false);
    }
  }

  return (
    <Card className="fade-up overflow-hidden" style={{ animationDelay: "200ms" }}>
      <CardHeader
        title="Disk backup"
        description="Profiles and meals live in this app. A copy is written to the app data folder so clearing app data cannot lose them."
        icon={<ArchiveIcon className="h-4 w-4" />}
      />
      <div className="space-y-3 p-5">
        <div className="rounded-[var(--radius-sm)] border border-border bg-surface-raised/50 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">Last backup</p>
          {latest ? (
            <>
              <p className="mt-1 text-sm font-semibold text-text-primary">{formatWhen(latest.savedAt)}</p>
              <p className="mt-1 text-[11px] text-text-tertiary">
                {describe(latest.summary)} · {latest.historyCount} earlier copies kept
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-text-primary">Not backed up yet</p>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-text-tertiary">
          Saves automatically a few seconds after any change. Automatic disk copies skip meal photos, while exported JSON files include photos and Gemini keys in plain text.
        </p>

        {status && <p className="text-xs font-medium text-accent">{status}</p>}
        {error && (
          <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/20 bg-danger-bg p-3 text-xs font-medium text-danger">
            {error}
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(event) => void handleFileChosen(event)}
        />

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => void backupNow()} disabled={busy}>
            Back up now
          </Button>
          {conflict && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingOverwrite(true)} disabled={busy}>
              Overwrite backup
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingRestore(true)} disabled={busy || !latest}>
            Restore from backup
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void exportFile()} disabled={busy}>
            Export file
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
            Import file
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmingRestore && latest !== null}
        title="Restore from backup?"
        description={latest ? `This replaces everything in this app with the backup from ${formatWhen(latest.savedAt)} (${describe(latest.summary)}).` : ""}
        confirmLabel="Restore"
        confirmVariant="primary"
        onConfirm={restore}
        onCancel={() => setConfirmingRestore(false)}
      />

      <ConfirmDialog
        open={pendingImport !== null}
        title="Import backup file?"
        description={pendingImport ? `This replaces everything in this app with the file from ${formatWhen(pendingImport.snapshot.savedAt)} (${describe(pendingImport.summary)}).` : ""}
        confirmLabel="Import"
        confirmVariant="primary"
        onConfirm={() => void confirmImport()}
        onCancel={() => setPendingImport(null)}
      />

      <ConfirmDialog
        open={confirmingOverwrite}
        title="Overwrite the backup?"
        description="The backup on disk is replaced with what this app holds now. The replaced copy stays in the backup history folder."
        confirmLabel="Overwrite"
        onConfirm={() => void backupNow(true)}
        onCancel={() => setConfirmingOverwrite(false)}
      />
    </Card>
  );
}
