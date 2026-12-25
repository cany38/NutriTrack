/**
 * Two way device sync for the browser local store.
 *
 * A computer and a phone each hold their own copy of the health data: the `ht:`
 * keys in localStorage plus the meal photos and avatars in IndexedDB. Sync
 * moves those copies onto each other over the local network, through the hub
 * the local server keeps on disk. Either direction is the same operation, so
 * the two devices converge on one state however often each of them syncs.
 *
 * Everything here rests on `mergeSyncRecords`, a join that is commutative and
 * idempotent and never throws away a change the other side still has. Each
 * record is one thing the app stores (one meal, one measurement, one profile)
 * keyed by where it lives plus its own id, and carries the stamp `t` of its
 * last observed change. The newer stamp wins; when the two sides disagree and
 * the stamps are equal, a deterministic tie break on the content picks the
 * same winner on both. Deletions travel as tombstone records, without which a
 * meal deleted on the computer would return with the next sync.
 *
 * The stamps come from `ht:syncSeen`, which remembers a content hash and a
 * stamp per record. A record whose hash still matches keeps its old stamp, so
 * an untouched record never looks like a fresh edit and cannot push a real
 * newer edit from the other device back out. Pure logic only; reading and
 * writing the stores lives in `sync-store`, the network in `sync-client`.
 */

export const SYNC_VERSION = 1;

/** localStorage key holding the per record stamps. Never synced itself. */
export const SYNC_SEEN_KEY = "ht:syncSeen";

export interface SyncRecord {
  /** `storageKey#itemId` for list items, plain `storageKey` for whole values. */
  key: string;
  /** Change stamp in milliseconds. Newer wins. */
  t: number;
  /** Stored value. Absent on a tombstone. */
  v?: unknown;
  /** Set when this record is a deletion. */
  d?: 1;
}

export interface SyncSeenEntry {
  t: number;
  h: string;
  d?: 1;
}

export type SyncSeen = Record<string, SyncSeenEntry>;

/** One stored thing to sync: the key it lives under plus its value. */
export interface SyncItem {
  key: string;
  v: unknown;
}

// ==========================================
// CONTENT HASH
// ==========================================

/** JSON with object keys sorted, so the same value always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const source = value as Record<string, unknown>;
  const keys = Object.keys(source).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(source[key])}`).join(",")}}`;
}

/**
 * Two independent FNV-1a passes so a hash collision needs both to collide.
 * The hash only decides "did this record change" and breaks equal stamp ties,
 * but a missed change would silently drop an edit, so it is worth the width.
 */
export function contentHash(value: unknown): string {
  const text = canonicalJson(value);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

export function recordKey(storageKey: string, itemId: string): string {
  return `${storageKey}#${itemId}`;
}

export function splitRecordKey(key: string): { storageKey: string; itemId: string | null } {
  const hash = key.lastIndexOf("#");
  if (hash <= 0) return { storageKey: key, itemId: null };
  return { storageKey: key.slice(0, hash), itemId: key.slice(hash + 1) };
}

// ==========================================
// BUILDING RECORDS FROM A STORE
// ==========================================

export interface BuildResult {
  records: SyncRecord[];
  seen: SyncSeen;
}

/**
 * Turns what a device holds into records plus the stamps to remember.
 *
 * A record that still hashes the same keeps its stamp. A new or changed one
 * gets a stamp past both the wall clock and everything already seen, so two
 * changes made within the same millisecond still order themselves. An item
 * that was here last time and is gone now becomes a tombstone, which is what
 * carries a deletion to the other device.
 */
export function buildSyncRecords(items: readonly SyncItem[], seen: SyncSeen, now: number): BuildResult {
  let clock = now;
  for (const entry of Object.values(seen)) {
    if (Number.isFinite(entry.t) && entry.t >= clock) clock = entry.t + 1;
  }

  const records: SyncRecord[] = [];
  const next: SyncSeen = {};
  const present = new Set<string>();

  for (const item of items) {
    if (typeof item.key !== "string" || item.key.length === 0) continue;
    present.add(item.key);
    const hash = contentHash(item.v);
    const previous = seen[item.key];
    const t = previous && previous.h === hash && !previous.d ? previous.t : clock++;
    records.push({ key: item.key, t, v: item.v });
    next[item.key] = { t, h: hash };
  }

  for (const [key, entry] of Object.entries(seen)) {
    if (present.has(key)) continue;
    if (entry.d) {
      records.push({ key, t: entry.t, d: 1 });
      next[key] = entry;
      continue;
    }
    const t = clock++;
    records.push({ key, t, d: 1 });
    next[key] = { t, h: entry.h, d: 1 };
  }

  records.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { records, seen: next };
}

// ==========================================
// MERGING
// ==========================================

function wins(candidate: SyncRecord, current: SyncRecord | undefined): boolean {
  if (!current) return true;
  if (candidate.t !== current.t) return candidate.t > current.t;
  return contentHash(candidate.v) > contentHash(current.v);
}

/**
 * Joins two record sets into the state both sides should end up with.
 *
 * Commutative and idempotent: merging in either order, or twice, gives the
 * same records. A tombstone is a record like any other and wins the same way,
 * so a deletion that is newer than an edit deletes it, and an edit that is
 * newer than a deletion revives the item.
 */
export function mergeSyncRecords(left: readonly SyncRecord[], right: readonly SyncRecord[]): SyncRecord[] {
  const merged = new Map<string, SyncRecord>();
  for (const record of left) {
    if (!isValidRecord(record)) continue;
    const current = merged.get(record.key);
    if (wins(record, current)) merged.set(record.key, record);
  }
  for (const record of right) {
    if (!isValidRecord(record)) continue;
    const current = merged.get(record.key);
    if (wins(record, current)) merged.set(record.key, record);
  }
  return [...merged.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function isValidRecord(value: unknown): value is SyncRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<SyncRecord>;
  if (typeof record.key !== "string" || record.key.length === 0 || record.key.length > 400) return false;
  if (typeof record.t !== "number" || !Number.isFinite(record.t) || record.t < 0) return false;
  if (record.d !== undefined && record.d !== 1) return false;
  return true;
}

export function isTombstone(record: SyncRecord): boolean {
  return record.d === 1;
}

/**
 * Groups live records by the storage key they belong to, so the caller can put
 * each group back where it came from. Tombstones are dropped here: their job is
 * done once they have removed the item.
 */
export function groupLiveRecords(records: readonly SyncRecord[]): Map<string, unknown[]> {
  const groups = new Map<string, unknown[]>();
  for (const record of records) {
    if (isTombstone(record)) continue;
    const { storageKey, itemId } = splitRecordKey(record.key);
    const group = groups.get(storageKey);
    if (itemId === null) {
      groups.set(storageKey, [record.v]);
    } else if (group) {
      group.push(record.v);
    } else {
      groups.set(storageKey, [record.v]);
    }
  }
  return groups;
}

/** The winning value of a whole key record, or null when it was deleted. */
export function scalarFromGroup(group: readonly unknown[] | undefined): string | null {
  if (!group || group.length === 0) return null;
  return typeof group[0] === "string" ? group[0] : JSON.stringify(group[0]);
}

/** Every record key that has a live value, as the stamps bookkeeping needs. */
export function seenFromRecords(records: readonly SyncRecord[]): SyncSeen {
  const seen: SyncSeen = {};
  for (const record of records) {
    if (!isValidRecord(record)) continue;
    seen[record.key] = isTombstone(record)
      ? { t: record.t, h: "", d: 1 }
      : { t: record.t, h: contentHash(record.v) };
  }
  return seen;
}

export function isSyncSeen(value: unknown): value is SyncSeen {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const item = entry as Partial<SyncSeenEntry>;
    return typeof item.t === "number" && Number.isFinite(item.t) && typeof item.h === "string" &&
      (item.d === undefined || item.d === 1);
  });
}