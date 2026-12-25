/**
 * Keeping the phone's LAN inbox and export current.
 *
 * The Java server only moves bytes: a peer's payload lands as a line in
 * `sync/incoming.ndjson`, and `sync/export.json` is what a peer pulling from
 * this phone receives. Deciding what those bytes mean is the web app's job, so
 * this glue drains the inbox through the shared merge and republishes the
 * export: on start up, when Java reports a new payload, and after anything
 * local changed. The merge is a join, so a peer that reads an export from
 * before a drain still converges on the next round.
 */

import { notifyExternalChange, subscribe } from "@/lib/storage";
import { SYNC_VERSION, isValidRecord, mergeSyncRecords, type SyncRecord } from "@/lib/sync";
import { applySyncRecords, collectSyncRecords } from "@/lib/sync-store";

import { SYNC_EXPORT_FILE, SYNC_INCOMING_FILE, native } from "./native";

/** The file a peer pulling from this phone reads. */
export async function publishSyncExport(): Promise<void> {
  const { records } = await collectSyncRecords();
  await native.writeFile({ path: SYNC_EXPORT_FILE, text: JSON.stringify({ version: SYNC_VERSION, records }) });
}

/**
 * Takes whatever peers posted, merges it into the local store, and republishes.
 *
 * `takeFile` empties the inbox in the same step that reads it, so a payload
 * that arrives while this runs is kept for the next drain instead of being
 * wiped unread.
 */
export async function drainSyncIncoming(): Promise<void> {
  const { text } = await native.takeFile({ path: SYNC_INCOMING_FILE });
  if (text) {
    const incoming: SyncRecord[] = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        const payload: unknown = JSON.parse(trimmed);
        const records = Array.isArray(payload) ? payload : (payload as { records?: unknown } | null)?.records;
        if (Array.isArray(records)) incoming.push(...records.filter(isValidRecord));
      } catch {
        // One unreadable line must not block the payloads after it.
      }
    }
    if (incoming.length > 0) {
      const local = await collectSyncRecords();
      await applySyncRecords(mergeSyncRecords(local.records, incoming));
      notifyExternalChange();
    }
  }
  await publishSyncExport();
}

/** One drain and publish, but only while sharing is on. */
export async function refreshLanSync(): Promise<void> {
  const raw: unknown = await native.lanStatus();
  let enabled = false;
  if (typeof raw === "object" && raw !== null) {
    if ("enabled" in raw) {
      enabled = (raw as { enabled?: unknown }).enabled === true;
    } else if ("body" in raw && typeof (raw as { body?: unknown }).body === "string") {
      try {
        enabled = (JSON.parse((raw as { body: string }).body) as { enabled?: unknown }).enabled === true;
      } catch {
        enabled = false;
      }
    }
  }
  if (!enabled) return;
  await drainSyncIncoming();
}

/**
 * Wires the refresh to everything that can change the data. Returns a stop
 * function so a test or a hot reload can take the wiring back out.
 */
export function installLanSync(): () => void {
  let timer = 0;
  let pending: Promise<void> = Promise.resolve();
  const queue = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      pending = pending.then(() => refreshLanSync()).catch(() => undefined);
    }, 300);
  };

  queue();
  const unsubscribe = subscribe(queue);
  let removeListener: (() => void) | null = null;
  void native
    .addListener("lanIncoming", queue)
    .then((handle) => {
      removeListener = handle.remove;
    })
    .catch(() => undefined);

  return () => {
    window.clearTimeout(timer);
    unsubscribe();
    removeListener?.();
  };
}