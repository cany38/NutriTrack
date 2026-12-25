import { BACKUP_VERSION, type BackupImages, type BackupSnapshot, type SnapshotSummary } from "./backup";
import { avatarRepository, dataUrlToBlob, imageRepository } from "./db";
import { restoreLocalData, snapshotLocalData } from "./storage";
import { collectImageItems } from "./sync-store";

export interface BackupResult {
  savedAt: string;
  summary: SnapshotSummary;
}

export interface LatestBackup {
  snapshot: BackupSnapshot;
  summary: SnapshotSummary;
  history: string[];
}

export interface RestoreResult {
  keys: number;
  images: number;
}

/** The server refused the snapshot because it looks like a wipe; `force` overrides it. */
export class BackupConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupConflictError";
  }
}

/** Sends the current `ht:` keys to the local server for writing to disk. */
export async function postBackup(force = false): Promise<BackupResult> {
  const snapshot: BackupSnapshot = {
    version: BACKUP_VERSION,
    savedAt: new Date().toISOString(),
    keys: snapshotLocalData(),
  };
  const response = await fetch("/api/backup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snapshot, force }),
  });
  const data = await response.json();
  if (response.status === 409) throw new BackupConflictError(data.error ?? "The backup on disk holds different data.");
  if (!response.ok) throw new Error(data.error ?? "Backup failed.");
  return { savedAt: data.savedAt, summary: data.summary };
}

/** Returns the newest snapshot on disk, or null when nothing is backed up yet. */
export async function fetchLatestBackup(): Promise<LatestBackup | null> {
  const response = await fetch("/api/backup");
  if (!response.ok) return null;
  const data = await response.json();
  return data.snapshot ? { snapshot: data.snapshot, summary: data.summary, history: data.history } : null;
}

/** Builds a portable JSON snapshot of all profiles, meals, measurements, settings and optional photos. */
export async function buildExportSnapshot(includeImages = true): Promise<BackupSnapshot> {
  const snapshot: BackupSnapshot = {
    version: BACKUP_VERSION,
    savedAt: new Date().toISOString(),
    keys: snapshotLocalData(),
  };
  if (!includeImages) return snapshot;
  const items = await collectImageItems();
  const meals: Record<string, string> = {};
  const avatars: Record<string, string> = {};
  for (const item of items) {
    if (typeof item.v !== "string") continue;
    if (item.key.startsWith("ht:img#")) meals[item.key.slice("ht:img#".length)] = item.v;
    else if (item.key.startsWith("ht:avatar#")) avatars[item.key.slice("ht:avatar#".length)] = item.v;
  }
  const images: BackupImages = {};
  if (Object.keys(meals).length > 0) images.meals = meals;
  if (Object.keys(avatars).length > 0) images.avatars = avatars;
  if (images.meals || images.avatars) snapshot.images = images;
  return snapshot;
}

/** Restores a backup snapshot (including any embedded photos) and updates the disk backup. */
export async function restoreBackupSnapshot(snapshot: BackupSnapshot): Promise<RestoreResult> {
  const keys = restoreLocalData(snapshot.keys);
  let images = 0;
  for (const [id, dataUrl] of Object.entries(snapshot.images?.meals ?? {})) {
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      await imageRepository.put(id, blob).catch(() => undefined);
      images += 1;
    }
  }
  for (const [id, dataUrl] of Object.entries(snapshot.images?.avatars ?? {})) {
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      await avatarRepository.put(id, blob).catch(() => undefined);
      images += 1;
    }
  }
  await postBackup(true).catch(() => undefined);
  return { keys, images };
}
