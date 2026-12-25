/**
 * The sync hub on disk.
 *
 * The hub is the merged record set both devices push to and pull from. It is
 * the only durable copy that crosses devices, so it lives in `data/` next to
 * the backups and is written the same way: through a sibling file, so an
 * interrupted write cannot leave a half written hub behind.
 *
 * Server side only: uses `fs`/`path`, must not enter a client bundle.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { resolveDataDir } from "./data-dir";
import { SYNC_VERSION, isValidRecord, mergeSyncRecords, type SyncRecord } from "./sync";

const HUB_DIR = path.join(resolveDataDir(), "sync");
const HUB_FILE = path.join(HUB_DIR, "hub.json");
const MAX_RECORDS = 200_000;
let hubQueue: Promise<unknown> = Promise.resolve();

interface HubFile {
  version: number;
  records: SyncRecord[];
}

export async function readHubRecords(): Promise<SyncRecord[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(HUB_FILE, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return [];
    const records = (parsed as Partial<HubFile>).records;
    return Array.isArray(records) ? records.filter(isValidRecord) : [];
  } catch {
    return [];
  }
}

/** Merges what a device sent into the hub and returns the whole merged state. */
export function mergeHubRecords(incoming: readonly SyncRecord[]): Promise<SyncRecord[]> {
  const next = hubQueue.then(async () => {
    const current = await readHubRecords();
    const merged = mergeSyncRecords(current, incoming).slice(-MAX_RECORDS);
    await writeHub(merged);
    return merged;
  });
  hubQueue = next.catch(() => undefined);
  return next;
}

async function writeHub(records: readonly SyncRecord[]): Promise<void> {
  await mkdir(HUB_DIR, { recursive: true });
  const payload: HubFile = { version: SYNC_VERSION, records: [...records] };
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
  const temporary = `${HUB_FILE}.${suffix}.tmp`;
  await writeFile(temporary, JSON.stringify(payload), "utf8");
  await rename(temporary, HUB_FILE);
}

/** This machine's addresses on the local network, for the pairing line. */
export function lanAddresses(): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) addresses.push(entry.address);
    }
  }
  return addresses.sort();
}

export function pairingUrls(token: string, port: number): string[] {
  return lanAddresses().map((address) => `http://${address}:${port}#pair=${token}`);
}

export function serverPort(request: Request): number {
  const host = request.headers.get("host") ?? "";
  const match = /:(\d+)$/.exec(host);
  if (match) return Number(match[1]);
  return Number(typeof process !== "undefined" && process.env ? process.env.PORT : 3000) || 3000;
}