const { contextBridge, ipcRenderer } = require("electron");

/**
 * Runs before the app's own scripts. On the first launch after installing, the
 * disk backup is copied into localStorage here, so the interface opens with the
 * profiles already present instead of an empty welcome screen.
 *
 * Only missing keys are written. A key the user deleted after the migration
 * stays deleted on later launches, and the one time marker stops this entirely.
 */
try {
  const origin = ipcRenderer.sendSync("ht:origin");
  if (origin && location.origin === origin) {
    const seed = ipcRenderer.sendSync("ht:seed");
    const entries = seed && seed.entries ? seed.entries : null;
    if (entries) {
      let applied = 0;
      for (const [key, value] of Object.entries(entries)) {
        if (!key.startsWith("ht:") || typeof value !== "string") continue;
        if (localStorage.getItem(key) === null) {
          localStorage.setItem(key, value);
          applied += 1;
        }
      }
      if (applied > 0) ipcRenderer.send("ht:seed-applied", applied);
      else ipcRenderer.send("ht:seed-checked");
    }
  }
} catch {
  // Storage can be unavailable during teardown. The normal restore panel remains.
}

try {
  contextBridge.exposeInMainWorld("nutritrackDesktop", {
    isDesktop: true,
    getLanSharing: () => ipcRenderer.invoke("ht:lan-get"),
    setLanSharing: (enabled) => ipcRenderer.invoke("ht:lan-set", enabled),
  });
} catch {
  // A browser tab has no desktop bridge and keeps the web sync panel.
}
