/**
 * Disk backup of the browser-local store.
 *
 * Profiles, meals and measurements live in localStorage, which the browser can
 * clear without warning and without a way back. These helpers describe a
 * snapshot of every `ht:` key so the local Next.js server can keep durable
 * copies on disk. Pure logic only; the file writing lives in the API route.
 */

export const BACKUP_VERSION = 1;
export const MAX_BACKUP_HISTORY = 20;
const KEY_PREFIX = "ht:";

export interface BackupImages {
  meals?: Record<string, string>;
  avatars?: Record<string, string>;
}

export interface BackupSnapshot {
  version: number;
  savedAt: string;
  keys: Record<string, string>;
  /** Optional base64 data URLs for meal photos and avatars, included in file exports. */
  images?: BackupImages;
}

export interface SnapshotSummary {
  keyCount: number;
  profileCount: number;
  entryCount: number;
  measurementCount: number;
  imageCount?: number;
}

export interface AcceptDecision {
  accepted: boolean;
  reason?: string;
}

function countIn(keys: Record<string, string>, predicate: (key: string) => boolean): number {
  let total = 0;
  for (const [key, raw] of Object.entries(keys)) {
    if (!predicate(key)) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) total += parsed.length;
    } catch {
      // A non-JSON value carries no records to count.
    }
  }
  return total;
}

function countImages(images: BackupImages | undefined): number {
  if (!images) return 0;
  return Object.keys(images.meals ?? {}).length + Object.keys(images.avatars ?? {}).length;
}

export function summarizeSnapshot(snapshot: BackupSnapshot): SnapshotSummary {
  const imageCount = countImages(snapshot.images);
  return {
    keyCount: Object.keys(snapshot.keys).length,
    profileCount: countIn(snapshot.keys, (key) => key === `${KEY_PREFIX}profiles`),
    entryCount: countIn(snapshot.keys, (key) => key.startsWith(`${KEY_PREFIX}entries:`)),
    measurementCount: countIn(snapshot.keys, (key) => key.startsWith(`${KEY_PREFIX}measurements:`)),
    ...(imageCount > 0 ? { imageCount } : {}),
  };
}

function isImageMap(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(
    ([id, dataUrl]) => id.length > 0 && id.length <= 200 && typeof dataUrl === "string" && dataUrl.startsWith("data:image/"),
  );
}

function isValidBackupImages(value: unknown): value is BackupImages {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.meals !== undefined && !isImageMap(candidate.meals)) return false;
  if (candidate.avatars !== undefined && !isImageMap(candidate.avatars)) return false;
  return true;
}

export function isBackupSnapshot(value: unknown): value is BackupSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== BACKUP_VERSION) return false;
  if (typeof candidate.savedAt !== "string" || Number.isNaN(Date.parse(candidate.savedAt))) return false;
  if (typeof candidate.keys !== "object" || candidate.keys === null || Array.isArray(candidate.keys)) return false;
  if (candidate.images !== undefined && !isValidBackupImages(candidate.images)) return false;
  return Object.entries(candidate.keys as Record<string, unknown>)
    .every(([key, raw]) => key.startsWith(KEY_PREFIX) && typeof raw === "string");
}

/** Parses an exported JSON backup file or disk latest.json snapshot. */
export function parseBackupFile(text: string): BackupSnapshot | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isBackupSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function backupExportFileName(savedAt = new Date().toISOString()): string {
  const date = /^\d{4}-\d{2}-\d{2}/.exec(savedAt)?.[0] ?? new Date().toISOString().slice(0, 10);
  return `nutritrack-backup-${date}.json`;
}

/**
 * Guards against the failure this feature exists for: a cleared browser posting
 * an empty snapshot over the only surviving copy. Losing every profile or every
 * meal at once is treated as a wipe rather than an edit, and needs `force`.
 */
export function shouldAcceptSnapshot(incoming: BackupSnapshot, existing: BackupSnapshot | null): AcceptDecision {
  if (!existing) return { accepted: true };
  const next = summarizeSnapshot(incoming);
  const previous = summarizeSnapshot(existing);
  if (previous.profileCount > 0 && next.profileCount === 0) {
    return { accepted: false, reason: `Refusing to overwrite ${previous.profileCount} backed up profile(s) with an empty snapshot.` };
  }
  if (previous.entryCount > 0 && next.entryCount === 0) {
    return { accepted: false, reason: `Refusing to overwrite ${previous.entryCount} backed up meal(s) with an empty snapshot.` };
  }
  // A cleared browser where someone starts a fresh profile before restoring holds
  // none of the backed up profiles. Writing that over the backup is a wipe too.
  const previousIds = profileIds(existing);
  const nextIds = profileIds(incoming);
  if (previousIds.size > 0 && nextIds.size > 0 && ![...nextIds].some((id) => previousIds.has(id))) {
    return { accepted: false, reason: `This browser holds none of the ${previousIds.size} backed up profile(s). Restore the backup first, or overwrite it on purpose.` };
  }
  return { accepted: true };
}

function profileIds(snapshot: BackupSnapshot): Set<string> {
  const ids = new Set<string>();
  try {
    const parsed: unknown = JSON.parse(snapshot.keys[`${KEY_PREFIX}profiles`] ?? "[]");
    if (!Array.isArray(parsed)) return ids;
    for (const item of parsed) {
      if (typeof item === "object" && item !== null && typeof (item as { id?: unknown }).id === "string") {
        ids.add((item as { id: string }).id);
      }
    }
  } catch {
    // Unreadable profiles count as none.
  }
  return ids;
}

/** Sortable, filesystem safe name so history files list in chronological order. */
export function backupFileName(savedAt: string): string {
  return `${savedAt.replace(/[:.]/g, "-")}.json`;
}

/** Reverses {@link backupFileName}. Null for names that did not come from it. */
export function historyFileTime(fileName: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(fileName);
  if (!match) return null;
  const time = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`);
  return Number.isNaN(time) ? null : time;
}

/**
 * Minimum spacing between history copies. The latest copy is still rewritten on
 * every change; history only needs to be dense enough to step back to, and a
 * copy per change would push a day's worth of history out within minutes.
 */
export const HISTORY_INTERVAL_MS = 15 * 60 * 1000;

export function shouldWriteHistory(fileNames: string[], savedAt: string, intervalMs = HISTORY_INTERVAL_MS): boolean {
  const saved = Date.parse(savedAt);
  const newest = fileNames.map(historyFileTime).filter((time): time is number => time !== null).sort((a, b) => b - a)[0];
  return newest === undefined || Number.isNaN(saved) || saved - newest >= intervalMs;
}

/** Days for which the newest copy is kept in addition to the newest {@link MAX_BACKUP_HISTORY} files. */
export const DAILY_BACKUP_DAYS = 30;

/**
 * Oldest first, the files to delete. Keeps the newest `keep` files plus the last
 * copy of each of the most recent `dailyDays` calendar days, so a burst of edits
 * can never push every older day out of reach.
 */
export function pruneHistory(fileNames: string[], keep = MAX_BACKUP_HISTORY, dailyDays = DAILY_BACKUP_DAYS): string[] {
  const sorted = [...fileNames].sort();
  const kept = new Set(sorted.slice(Math.max(0, sorted.length - keep)));
  const newestPerDay = new Map<string, string>();
  for (const name of sorted) {
    if (historyFileTime(name) !== null) newestPerDay.set(name.slice(0, 10), name);
  }
  for (const name of [...newestPerDay.values()].slice(-dailyDays)) kept.add(name);
  return sorted.filter((name) => !kept.has(name));
}
