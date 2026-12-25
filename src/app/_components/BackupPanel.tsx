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
import { useI18n } from "@/lib/i18n";
import { Button, Card, CardHeader, ConfirmDialog } from "./ui";

function ArchiveIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 7.5h16.5v11.25a1.5 1.5 0 01-1.5 1.5H5.25a1.5 1.5 0 01-1.5-1.5V7.5zM2.25 4.5h19.5v3H2.25v-3zM9.75 11.25h4.5" />
    </svg>
  );
}

interface PanelState {
  savedAt: string;
  summary: SnapshotSummary;
  historyCount: number;
}

export function BackupPanel() {
  const { t, dateTime, message } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [latest, setLatest] = useState<PanelState | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingRestore, setConfirmingRestore] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ snapshot: BackupSnapshot; summary: SnapshotSummary } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [confirmingOverwrite, setConfirmingOverwrite] = useState(false);

  function formatWhen(iso: string): string {
    return dateTime(iso, { dateStyle: "medium", timeStyle: "short" });
  }

  function describe(summary: SnapshotSummary): string {
    return t("backup.summary", {
      profiles: summary.profileCount,
      meals: summary.entryCount,
      measures: summary.measurementCount,
    });
  }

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
      setStatus(t("backup.status.backedUp", { summary: describe(result.summary) }));
    } catch (cause) {
      setConflict(cause instanceof BackupConflictError);
      setError(cause instanceof Error ? message(cause.message) : t("backup.error.failed"));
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
      if (!data) throw new Error(t("backup.error.none"));
      const count = restoreLocalData(data.snapshot.keys);
      setStatus(t("backup.status.restored", { count, date: formatWhen(data.snapshot.savedAt) }));
      window.setTimeout(() => window.location.reload(), 800);
    } catch (cause) {
      setError(cause instanceof Error ? message(cause.message) : t("backup.error.restoreFailed"));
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
      setStatus(t("backup.status.exported", { summary: describe(summary) }));
    } catch {
      setError(t("backup.error.exportFailed"));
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
        setError(t("backup.error.invalidFile"));
        return;
      }
      setPendingImport({ snapshot: parsed, summary: summarizeSnapshot(parsed) });
    } catch {
      setError(t("backup.error.invalidFile"));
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
      setStatus(t("backup.status.restored", { count: result.keys, date: formatWhen(snapshot.savedAt) }));
      window.setTimeout(() => window.location.reload(), 800);
    } catch (cause) {
      setError(cause instanceof Error ? message(cause.message) : t("backup.error.restoreFailed"));
      setBusy(false);
    }
  }

  return (
    <Card className="rounded-[var(--radius-xl)] border border-border bg-surface overflow-hidden">
      <CardHeader
        title={t("backup.title")}
        description={t("backup.desc")}
        icon={<ArchiveIcon className="h-4 w-4" />}
      />
      <div className="space-y-4 p-5">
        <div className="rounded-[var(--radius-lg)] border border-border bg-surface-raised p-4">
          <p className="text-xs font-semibold text-text-primary">{t("backup.last")}</p>
          {latest ? (
            <>
              <p className="mt-1 text-sm font-semibold text-text-primary">{formatWhen(latest.savedAt)}</p>
              <p className="mt-1 text-xs text-text-tertiary">
                {t("backup.copies", { summary: describe(latest.summary), count: latest.historyCount })}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold text-text-secondary">{t("backup.never")}</p>
          )}
        </div>

        <p className="text-xs leading-relaxed text-text-tertiary">
          {t("backup.note")} {t("backup.fileNote")}
        </p>

        {status && <p className="text-xs font-medium text-accent">{status}</p>}
        {error && (
          <p role="alert" className="rounded-[var(--radius-lg)] border border-danger/20 bg-danger-bg p-3.5 text-xs font-medium text-danger">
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
          <Button type="button" variant="secondary" size="md" onClick={() => void backupNow()} disabled={busy}>
            {t("backup.action.backupNow")}
          </Button>
          {conflict && (
            <Button type="button" variant="danger" size="md" onClick={() => setConfirmingOverwrite(true)} disabled={busy}>
              {t("backup.action.overwrite")}
            </Button>
          )}
          <Button type="button" variant="ghost" size="md" onClick={() => setConfirmingRestore(true)} disabled={busy || !latest}>
            {t("backup.action.restore")}
          </Button>
          <Button type="button" variant="ghost" size="md" onClick={() => void exportFile()} disabled={busy}>
            {t("backup.action.exportFile")}
          </Button>
          <Button type="button" variant="ghost" size="md" onClick={() => fileInputRef.current?.click()} disabled={busy}>
            {t("backup.action.importFile")}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmingRestore && latest !== null}
        title={t("backup.dialog.restoreTitle")}
        description={latest ? t("backup.dialog.restoreDesc", { date: formatWhen(latest.savedAt), summary: describe(latest.summary) }) : ""}
        confirmLabel={t("backup.action.restore")}
        confirmVariant="primary"
        onConfirm={restore}
        onCancel={() => setConfirmingRestore(false)}
      />

      <ConfirmDialog
        open={pendingImport !== null}
        title={t("backup.dialog.importTitle")}
        description={pendingImport ? t("backup.dialog.importDesc", { date: formatWhen(pendingImport.snapshot.savedAt), summary: describe(pendingImport.summary) }) : ""}
        confirmLabel={t("backup.action.importFile")}
        confirmVariant="primary"
        onConfirm={() => void confirmImport()}
        onCancel={() => setPendingImport(null)}
      />

      <ConfirmDialog
        open={confirmingOverwrite}
        title={t("backup.dialog.overwriteTitle")}
        description={t("backup.dialog.overwriteDesc")}
        confirmLabel={t("backup.action.overwrite")}
        onConfirm={() => void backupNow(true)}
        onCancel={() => setConfirmingOverwrite(false)}
      />
    </Card>
  );
}
