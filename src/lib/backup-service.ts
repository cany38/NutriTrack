/**
 * The backup write policy, once, for both places a backup is written.
 *
 * The local server keeps backups in `data/backups` on disk; the Android app
 * has no project folder behind it and keeps them in its own files directory.
 * The decision of what may be written, what must first go to history and what
 * is a wipe rather than an edit has to be the same on both, so it lives here
 * as pure steps over a small file interface. The route and the mobile bridge
 * only do the reading and writing.
 */

import {
  backupFileName,
  isBackupSnapshot,
  pruneHistory,
  shouldAcceptSnapshot,
  shouldWriteHistory,
  summarizeSnapshot,
  type BackupSnapshot,
} from "./backup";

/** The one file name that is the newest copy, never part of history. */
export const LATEST_NAME = "latest.json";

export const MAX_BODY_BYTES = 32 * 1024 * 1024;

export interface BackupFiles {
  /** Text of the newest copy, or null when nothing is backed up yet. */
  readLatest(): Promise<string | null>;
  /** File names in the history folder, in any order. */
  listHistory(): Promise<string[]>;
  writeHistory(name: string, contents: string): Promise<void>;
  writeLatest(contents: string): Promise<void>;
  deleteHistory(name: string): Promise<void>;
}

export interface BackupHandlerResult {
  status: number;
  body: unknown;
}

function jsonError(message: string, status: number, extra: Record<string, unknown> = {}): BackupHandlerResult {
  return { status, body: { error: message, ...extra } };
}

async function readLatestSnapshot(files: BackupFiles): Promise<BackupSnapshot | null> {
  try {
    const text = await files.readLatest();
    if (text === null) return null;
    const parsed: unknown = JSON.parse(text);
    return isBackupSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Newest snapshot plus its summary and the history names, newest first. */
export async function handleBackupGet(files: BackupFiles): Promise<BackupHandlerResult> {
  const latest = await readLatestSnapshot(files);
  if (!latest) return { status: 200, body: { snapshot: null, summary: null, history: [] } };
  let history: string[] = [];
  try {
    history = (await files.listHistory()).filter((name) => name !== LATEST_NAME && name.endsWith(".json")).sort().reverse();
  } catch {
    // A missing history folder simply means no history yet.
  }
  return { status: 200, body: { snapshot: latest, summary: summarizeSnapshot(latest), history } };
}

/**
 * Accepts a snapshot and writes it, or refuses a wipe.
 *
 * The request body is the same shape the client posts: `{ snapshot, force }`.
 * A `force` write replaces data the guard flagged, so that data is first kept
 * as a history copy of its own.
 */
export async function handleBackupPost(files: BackupFiles, text: string): Promise<BackupHandlerResult> {
  if (text.length > MAX_BODY_BYTES) {
    return jsonError("Snapshot exceeds the 32 MiB limit.", 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonError("Invalid request data.", 400);
  }

  const payload = body as { snapshot?: unknown; force?: unknown };
  const snapshot = payload?.snapshot;
  if (!isBackupSnapshot(snapshot)) {
    return jsonError("Invalid backup snapshot.", 400);
  }

  const existing = await readLatestSnapshot(files);
  const decision = shouldAcceptSnapshot(snapshot, existing);
  if (!decision.accepted && payload.force !== true) {
    return jsonError(decision.reason ?? "The backup on disk holds different data.", 409, {
      summary: summarizeSnapshot(snapshot),
      existingSummary: existing ? summarizeSnapshot(existing) : null,
    });
  }

  try {
    const contents = JSON.stringify(snapshot);
    const historyNames = (await files.listHistory()).filter((name) => name !== LATEST_NAME && name.endsWith(".json"));
    // A forced write replaces data the guard flagged, so that data stays in history.
    if (!decision.accepted && existing && !historyNames.includes(backupFileName(existing.savedAt))) {
      await files.writeHistory(backupFileName(existing.savedAt), JSON.stringify(existing));
    }
    if (shouldWriteHistory(historyNames, snapshot.savedAt)) {
      await files.writeHistory(backupFileName(snapshot.savedAt), contents);
    }
    await files.writeLatest(contents);
    const names = (await files.listHistory()).filter((name) => name !== LATEST_NAME && name.endsWith(".json"));
    await Promise.all(pruneHistory(names).map((name) => files.deleteHistory(name).catch(() => undefined)));
  } catch {
    return jsonError("Could not write the backup to disk.", 500);
  }

  return { status: 200, body: { savedAt: snapshot.savedAt, summary: summarizeSnapshot(snapshot) } };
}