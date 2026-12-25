import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  LATEST_NAME,
  handleBackupGet,
  handleBackupPost,
  type BackupFiles,
  type BackupHandlerResult,
} from "@/lib/backup-service";
import { resolveDataDir } from "@/lib/data-dir";
import { isTrustedLocalRequest } from "@/lib/host-access";

export const runtime = "nodejs";

const BACKUP_DIR = path.join(resolveDataDir(), "backups");
const LATEST = path.join(BACKUP_DIR, LATEST_NAME);
let backupQueue: Promise<unknown> = Promise.resolve();

/** Write to a sibling file first so an interrupted write cannot truncate the backup. */
async function writeAtomic(target: string, contents: string): Promise<void> {
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
  const temporary = `${target}.${suffix}.tmp`;
  await writeFile(temporary, contents, "utf8");
  await rename(temporary, target);
}

function historyName(name: string): string {
  if (name !== path.basename(name) || !name.endsWith(".json")) throw new Error("Unsafe backup file name.");
  return path.join(BACKUP_DIR, name);
}

const files: BackupFiles = {
  async readLatest() {
    try {
      return await readFile(LATEST, "utf8");
    } catch {
      return null;
    }
  },
  async listHistory() {
    return readdir(BACKUP_DIR);
  },
  async writeHistory(name, contents) {
    await mkdir(BACKUP_DIR, { recursive: true });
    await writeAtomic(historyName(name), contents);
  },
  async writeLatest(contents) {
    await mkdir(BACKUP_DIR, { recursive: true });
    await writeAtomic(LATEST, contents);
  },
  async deleteHistory(name) {
    await unlink(historyName(name));
  },
};

function forbidden(): Response {
  return Response.json({ error: "Backups are only available to this computer." }, { status: 403 });
}

function respond(result: BackupHandlerResult): Response {
  return Response.json(result.body, { status: result.status });
}

export async function GET(request: Request) {
  if (!isTrustedLocalRequest(request)) return forbidden();
  return respond(await handleBackupGet(files));
}

export async function POST(request: Request) {
  if (!isTrustedLocalRequest(request)) return forbidden();
  // A JSON content type forces a CORS preflight on any cross site attempt.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "Expected JSON data." }, { status: 415 });
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return Response.json({ error: "Invalid request data." }, { status: 400 });
  }
  const task = backupQueue.then(() => handleBackupPost(files, text));
  backupQueue = task.catch(() => undefined);
  return respond(await task);
}