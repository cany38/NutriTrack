import { LATEST_NAME, type BackupFiles } from "@/lib/backup-service";

import { BACKUP_DIR, native } from "./native";

/**
 * The backup folder inside the app's own storage.
 *
 * The phone has no `data` folder to write to, so the shared backup policy runs
 * over these plugin calls instead of `node:fs`. Java keeps every path inside
 * the sandbox, and the name check here keeps history names flat and readable.
 */

function historyPath(name: string): string {
  const flat = name.split(/[/\\]/).pop() ?? "";
  if (name !== flat || !name.endsWith(".json")) {
    throw new Error("Unsafe backup file name.");
  }
  return `${BACKUP_DIR}/${name}`;
}

export const mobileBackupFiles: BackupFiles = {
  async readLatest() {
    return (await native.readFile({ path: `${BACKUP_DIR}/${LATEST_NAME}` })).text;
  },
  async listHistory() {
    return (await native.listDir({ path: BACKUP_DIR })).names;
  },
  async writeHistory(name, contents) {
    await native.writeFile({ path: historyPath(name), text: contents });
  },
  async writeLatest(contents) {
    await native.writeFile({ path: `${BACKUP_DIR}/${LATEST_NAME}`, text: contents });
  },
  async deleteHistory(name) {
    await native.deleteFile({ path: historyPath(name) });
  },
};