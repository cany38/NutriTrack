import path from "node:path";

/**
 * Where the server keeps durable data: backups and the sync hub.
 *
 * The web app uses `data/` next to the project. The desktop shell sets
 * `HT_DATA_DIR` so the same files live under the user's AppData folder, outside
 * the installed program, where an update cannot replace them.
 */
export function resolveDataDir(): string {
  const configured = process.env.HT_DATA_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "data");
}
