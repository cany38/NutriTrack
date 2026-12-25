/**
 * Reading and writing the browser local store for sync.
 *
 * `sync.ts` decides what wins; this file knows where the things live. The
 * `ht:` keys in localStorage come apart into one record per profile, meal,
 * measurement and recommendation, so a meal added on the phone merges with a
 * meal added on the computer instead of one list overwriting the other. The
 * photos in IndexedDB travel the same way, as one record per image.
 *
 * Server side never imports this: it touches `localStorage` and `indexedDB`.
 */

import { avatarRepository, dataUrlToBlob, imageRepository } from "./db";
import {
  SYNC_SEEN_KEY,
  buildSyncRecords,
  groupLiveRecords,
  isSyncSeen,
  recordKey,
  seenFromRecords,
  splitRecordKey,
  type SyncItem,
  type SyncRecord,
  type SyncSeen,
} from "./sync";

const KEY_PREFIX = "ht:";
/** Record keys of the IndexedDB images: `ht:img#<imageId>` and `ht:avatar#<id>`. */
const MEAL_IMAGE_KEY = "ht:img";
const AVATAR_KEY = "ht:avatar";

/**
 * Keys that describe this device rather than the health data, so each device
 * keeps its own: which hub it is paired with, when it last synced, the
 * stamps that drive the merge, and the interface language.
 */
const DEVICE_LOCAL_KEYS = new Set([SYNC_SEEN_KEY, "ht:syncHub", "ht:syncLast", "ht:language"]);

interface CollectionSpec {
  /** Keys this spec owns: exact match, or prefix when `colon` is set. */
  prefix: string;
  exact: boolean;
  idOf: (item: unknown) => string | null;
  order: (left: unknown, right: unknown) => number;
}

function field(item: unknown, name: string): string {
  if (typeof item !== "object" || item === null) return "";
  const value = (item as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}

function byFields(...names: string[]) {
  return (left: unknown, right: unknown): number => {
    for (const name of names) {
      const order = field(left, name).localeCompare(field(right, name));
      if (order !== 0) return order;
    }
    return field(left, "id").localeCompare(field(right, "id"));
  };
}

/** How each `ht:` list is identified and put back in order after a merge. */
const COLLECTIONS: CollectionSpec[] = [
  { prefix: "ht:profiles", exact: true, idOf: (item) => idOrNull(field(item, "id")), order: byFields("createdAt") },
  { prefix: "ht:entries:", exact: false, idOf: (item) => idOrNull(field(item, "id")), order: byFields("createdAt") },
  { prefix: "ht:measurements:", exact: false, idOf: (item) => idOrNull(field(item, "date")), order: byFields("date") },
  { prefix: "ht:activityCheckIns:", exact: false, idOf: (item) => idOrNull(field(item, "day")), order: byFields("day") },
  { prefix: "ht:workoutRecommendations:", exact: false, idOf: (item) => idOrNull(field(item, "day")), order: byFields("day", "generatedAt") },
  { prefix: "ht:recipeRecommendations:", exact: false, idOf: (item) => idOrNull(field(item, "day")), order: byFields("day", "generatedAt") },
];

function idOrNull(id: string): string | null {
  return id.length > 0 && id.length <= 200 ? id : null;
}

function collectionFor(key: string): CollectionSpec | null {
  for (const spec of COLLECTIONS) {
    if (spec.exact ? key === spec.prefix : key.startsWith(spec.prefix)) return spec;
  }
  return null;
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

// ==========================================
// COLLECTING
// ==========================================

/**
 * Every stored thing as sync items. A list becomes one item per row, so rows
 * merge across devices; anything else is one item for the whole value. A list
 * that cannot be parsed is left out entirely: treating it as empty would
 * tombstone rows the other device still has.
 */
export function collectStorageItems(): SyncItem[] {
  const items: SyncItem[] = [];
  if (!isBrowser()) return items;
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key || !key.startsWith(KEY_PREFIX) || DEVICE_LOCAL_KEYS.has(key)) continue;
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const spec = collectionFor(key);
    if (!spec) {
      items.push({ key, v: raw });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const item of parsed) {
      const id = spec.idOf(item);
      if (id !== null) items.push({ key: recordKey(key, id), v: item });
    }
  }
  return items;
}

/** Meal photos and avatars as sync items, one per image. */
export async function collectImageItems(): Promise<SyncItem[]> {
  const items: SyncItem[] = [];
  if (!isBrowser()) return items;
  const ids = referencedImageIds();
  for (const id of ids.meals) {
    const dataUrl = await readImage(imageRepository, id);
    if (dataUrl) items.push({ key: recordKey(MEAL_IMAGE_KEY, id), v: dataUrl });
  }
  for (const id of ids.avatars) {
    const dataUrl = await readImage(avatarRepository, id);
    if (dataUrl) items.push({ key: recordKey(AVATAR_KEY, id), v: dataUrl });
  }
  return items;
}

function referencedImageIds(): { meals: Set<string>; avatars: Set<string> } {
  const meals = new Set<string>();
  const avatars = new Set<string>();
  if (!isBrowser()) return { meals, avatars };
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key) continue;
    if (key.startsWith("ht:entries:")) {
      for (const item of parseList(key)) meals.add(field(item, "imageId") || field(item, "id"));
    } else if (key === "ht:profiles") {
      for (const item of parseList(key)) avatars.add(field(item, "avatarImageId") || field(item, "id"));
    }
  }
  meals.delete("");
  avatars.delete("");
  return { meals, avatars };
}

function parseList(key: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readImage(repository: { get(id: string): Promise<Blob | null> }, id: string): Promise<string | null> {
  try {
    const blob = await repository.get(id);
    if (!blob) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(blob);
  });
}

// ==========================================
// STAMPS
// ==========================================

export function readSeen(): SyncSeen {
  if (!isBrowser()) return {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SYNC_SEEN_KEY) ?? "{}");
    return isSyncSeen(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSeen(seen: SyncSeen): void {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(SYNC_SEEN_KEY, JSON.stringify(seen));
  } catch {
    // A full quota must not break the sync that is already in progress.
  }
}

// ==========================================
// COLLECT AND APPLY
// ==========================================

export interface CollectedRecords {
  records: SyncRecord[];
  seen: SyncSeen;
}

/** Reads everything, stamps what changed, and remembers the new stamps. */
export async function collectSyncRecords(now = Date.now()): Promise<CollectedRecords> {
  const items = [...collectStorageItems(), ...(await collectImageItems())];
  const result = buildSyncRecords(items, readSeen(), now);
  writeSeen(result.seen);
  return result;
}

/**
 * Writes merged records back over the store. Each list is rebuilt from its
 * surviving rows, a whole value is replaced or removed, and images are stored
 * or deleted in IndexedDB.
 */
export async function applySyncRecords(records: readonly SyncRecord[]): Promise<void> {
  if (!isBrowser()) return;
  const groups = groupLiveRecords(records);
  const touched = new Set<string>();
  for (const record of records) touched.add(splitRecordKey(record.key).storageKey);

  for (const storageKey of touched) {
    if (DEVICE_LOCAL_KEYS.has(storageKey)) continue;
    const spec = collectionFor(storageKey);
    const values = groups.get(storageKey) ?? [];
    if (spec) {
      writeCollection(storageKey, values, spec);
    } else if (storageKey === MEAL_IMAGE_KEY || storageKey === AVATAR_KEY) {
      continue;
    } else if (values.length > 0 && typeof values[0] === "string") {
      localStorage.setItem(storageKey, values[0]);
    } else {
      localStorage.removeItem(storageKey);
    }
  }

  await applyImageRecords(records);
  writeSeen(seenFromRecords(records));
}

function writeCollection(storageKey: string, values: readonly unknown[], spec: CollectionSpec): void {
  const rows = values.filter((item) => spec.idOf(item) !== null).sort(spec.order);
  try {
    localStorage.setItem(storageKey, JSON.stringify(rows));
  } catch {
    // Out of quota: the store keeps the previous list rather than a broken one.
  }
}

async function applyImageRecords(records: readonly SyncRecord[]): Promise<void> {
  for (const record of records) {
    const { storageKey, itemId } = splitRecordKey(record.key);
    if (itemId === null) continue;
    // Only the two image collections touch IndexedDB; a tombstone of a meal
    // row must never reach in and delete an image that shares its id.
    if (storageKey !== MEAL_IMAGE_KEY && storageKey !== AVATAR_KEY) continue;
    const repository = storageKey === MEAL_IMAGE_KEY ? imageRepository : avatarRepository;
    if (record.d === 1) {
      await repository.delete(itemId).catch(() => undefined);
      continue;
    }
    const blob = typeof record.v === "string" ? dataUrlToBlob(record.v) : null;
    if (blob) await repository.put(itemId, blob).catch(() => undefined);
  }
}

export function mealImageKey(imageId: string): string {
  return recordKey(MEAL_IMAGE_KEY, imageId);
}

export function avatarKey(profileId: string): string {
  return recordKey(AVATAR_KEY, profileId);
}