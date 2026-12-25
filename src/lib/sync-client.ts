/**
 * Talking to the sync hub over the local network.
 *
 * The hub is the local server: it keeps the merged record set on disk and both
 * devices push and pull against it. On the computer that is simply the server
 * the app is already running on, so the address is empty. On the phone the
 * user pastes the pairing line the computer shows, which is its address on the
 * local network plus the pairing token.
 *
 * One round trip does the whole sync: send what this device holds, get back
 * what the hub holds, merge, write. Merging is commutative, so the order the
 * two devices sync in does not matter.
 */

import {
  SYNC_VERSION,
  isValidRecord,
  mergeSyncRecords,
  type SyncRecord,
} from "./sync";
import { isStandalone } from "./platform";
import { applySyncRecords, collectSyncRecords } from "./sync-store";

const HUB_KEY = "ht:syncHub";

export interface SyncHub {
  /** Origin of the hub, e.g. `http://192.168.1.10:3000`. Empty for this device's own server. */
  url: string;
  /** Pairing token. Empty when the hub is this device's own server. */
  token: string;
  /** What the user calls the device on the other end. */
  label: string;
}

export interface SyncOutcome {
  /** Records this device sent. */
  pushed: number;
  /** Records the hub returned that were not already here. */
  pulled: number;
  /** Live records after the merge. */
  total: number;
  finishedAt: string;
}

export class SyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncError";
  }
}

// ==========================================
// PAIRING
// ==========================================

/** The line the user hands to the other device: address plus token. */
export function parsePairingLine(line: string): SyncHub {
  const trimmed = line.trim();
  if (trimmed.length === 0) throw new SyncError("Paste the pairing line the other device shows.");
  let url: URL;
  try {
    url = new URL(trimmed.replace(/#.*$/, ""));
  } catch {
    throw new SyncError("That does not look like a pairing line. It should start with http://");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SyncError("The pairing line has to be an http address on the local network.");
  }
  const token = tokenFromLine(trimmed, url);
  if (!token) throw new SyncError("The pairing line carries no token. Copy it again from the other device.");
  return { url: url.origin, token, label: url.hostname };
}

function tokenFromLine(line: string, url: URL): string | null {
  const hash = line.indexOf("#");
  const params = new URLSearchParams(hash >= 0 ? line.slice(hash + 1) : "");
  const fromHash = params.get("pair");
  if (fromHash) return fromHash;
  const fromQuery = url.searchParams.get("pair");
  return fromQuery;
}

export function formatPairingLine(url: string, token: string): string {
  return `${url}#pair=${token}`;
}

// ==========================================
// HUB CONFIGURATION
// ==========================================

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

export function getSyncHub(): SyncHub | null {
  if (!isBrowser()) return null;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HUB_KEY) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return null;
    const hub = parsed as Partial<SyncHub>;
    if (typeof hub.url !== "string" || typeof hub.token !== "string") return null;
    return { url: hub.url.replace(/\/$/, ""), token: hub.token, label: typeof hub.label === "string" ? hub.label : "" };
  } catch {
    return null;
  }
}

export function setSyncHub(hub: SyncHub): void {
  if (!isBrowser()) return;
  localStorage.setItem(HUB_KEY, JSON.stringify(hub));
}

export function clearSyncHub(): void {
  if (!isBrowser()) return;
  localStorage.removeItem(HUB_KEY);
}

// ==========================================
// SYNCING
// ==========================================

export interface SyncSessionOptions {
  fetchImpl?: typeof fetch;
  now?: number;
}

/**
 * Pushes this device's records, pulls the hub's, and stores the merge.
 *
 * Without a configured hub the device syncs against its own server, which is
 * how the computer keeps its browser store in step with the hub that a phone
 * pulls from.
 */
export async function syncWithHub(hub: SyncHub | null = getSyncHub(), options: SyncSessionOptions = {}): Promise<SyncOutcome> {
  if (!hub && isStandalone()) {
    throw new SyncError("This device has no server of its own. Paste the pairing line from the other device first.");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = hub?.url ?? "";
  const local = await collectSyncRecords(options.now ?? Date.now());

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (hub?.token) headers["x-sync-token"] = hub.token;

  let response: Response;
  try {
    response = await fetchImpl(`${base}/api/sync`, {
      method: "POST",
      headers,
      body: JSON.stringify({ version: SYNC_VERSION, records: local.records }),
    });
  } catch {
    throw new SyncError("The other device did not answer. Check that it is on and on this network.");
  }

  const payload = await readJson(response);
  if (!response.ok) {
    throw new SyncError(errorMessage(response.status, payload));
  }
  const remote = readRecords(payload);
  const merged = mergeSyncRecords(local.records, remote);
  await applySyncRecords(merged);

  const before = new Set(local.records.filter((record) => record.d !== 1).map((record) => record.key));
  const pulled = merged.filter((record) => record.d !== 1 && !before.has(record.key)).length;
  return {
    pushed: local.records.length,
    pulled,
    total: merged.filter((record) => record.d !== 1).length,
    finishedAt: new Date().toISOString(),
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readRecords(payload: unknown): SyncRecord[] {
  if (typeof payload !== "object" || payload === null) return [];
  const records = (payload as { records?: unknown }).records;
  if (!Array.isArray(records)) return [];
  return records.filter(isValidRecord);
}

function errorMessage(status: number, payload: unknown): string {
  const message = typeof payload === "object" && payload !== null
    ? (payload as { error?: unknown }).error
    : undefined;
  if (typeof message === "string" && message.length > 0) return message;
  if (status === 401 || status === 403) return "The other device refused the token. Pair again.";
  if (status === 404) return "That device has no sync service. Update it and try again.";
  return `The other device answered with ${status}.`;
}