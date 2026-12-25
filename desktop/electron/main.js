const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const APP_NAME = "NutriTrack";
const APPLET_ID = "com.cany38.nutritrack";

app.setName(APP_NAME);
// Tests and separate launches can keep their data in another folder. Without
// the variable the app always uses the normal per-user AppData location.
const USER_DATA_OVERRIDE = process.env.NUTRITRACK_USER_DATA?.trim();
const USER_DATA = USER_DATA_OVERRIDE ? path.resolve(USER_DATA_OVERRIDE) : path.join(app.getPath("appData"), APP_NAME);
app.setPath("userData", USER_DATA);

const DATA_DIR = path.join(USER_DATA, "data");
const LOG_DIR = path.join(USER_DATA, "logs");
const SEED_MARKER = path.join(USER_DATA, "migration-seed.json");
const WINDOW_STATE = path.join(USER_DATA, "window-state.json");
const LEGACY_MARKER = path.join(USER_DATA, "migration-disk.json");
const PORT_FILE = path.join(USER_DATA, "port.json");
const LAN_FILE = path.join(USER_DATA, "lan.json");

// The page origin is the storage identity. It must be the same on every launch
// or the browser's localStorage and IndexedDB would look empty. The chosen port
// is written once and reused; this list only decides the first choice.
const PORT_CANDIDATES = [43117, 43118, 43119, 43123, 43127, 43133, 43141, 43151];

const SERVER_DIR = app.isPackaged
  ? path.join(process.resourcesPath, "server")
  : path.join(__dirname, "..", "server");
const SPLASH_FILE = path.join(__dirname, "splash.html");
const ICON_FILE = path.join(__dirname, "icon.png");

let mainWindow = null;
let serverProcess = null;
let serverPort = null;
let appOrigin = null;
let quitting = false;
let serverRestarting = false;
let seedPayload = null;
let lanState = { enabled: false, lanToken: null, hostToken: null };

function log(message) {
  try {
    fs.appendFileSync(path.join(LOG_DIR, "desktop.log"), `${new Date().toISOString()} ${message}\n`);
  } catch {
    // Logging must never take the app down.
  }
}

function ensureDirectories() {
  for (const dir of [USER_DATA, DATA_DIR, LOG_DIR, path.join(DATA_DIR, "backups")]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}

/**
 * Optional one-time import from an older data folder. It runs only when the
 * user sets HT_LEGACY_DATA_DIR explicitly. Nothing is found automatically.
 */
function migrateLegacyData() {
  if (fs.existsSync(LEGACY_MARKER)) return;
  const candidate = process.env.HT_LEGACY_DATA_DIR?.trim();
  if (!candidate) return;

  try {
    if (path.resolve(candidate) === path.resolve(DATA_DIR)) return;
    const oldBackups = path.join(candidate, "backups");
    if (!fs.existsSync(path.join(oldBackups, "latest.json"))) return;

    fs.cpSync(oldBackups, path.join(DATA_DIR, "backups"), { recursive: true, force: false, errorOnExist: false });
    const oldSync = path.join(candidate, "sync");
    if (fs.existsSync(oldSync)) {
      fs.cpSync(oldSync, path.join(DATA_DIR, "sync"), { recursive: true, force: false, errorOnExist: false });
    }
    writeJson(LEGACY_MARKER, { checkedAt: new Date().toISOString(), copiedFrom: candidate });
    log(`Copied legacy data from ${candidate}`);
  } catch (error) {
    log(`Legacy copy from ${candidate} failed: ${error.message}`);
  }
}

/** Reads the disk backup once so the first page load can seed localStorage. */
function loadSeedPayload() {
  if (fs.existsSync(SEED_MARKER)) return null;
  try {
    const text = fs.readFileSync(path.join(DATA_DIR, "backups", "latest.json"), "utf8");
    const snapshot = JSON.parse(text);
    if (!snapshot || typeof snapshot.keys !== "object" || snapshot.keys === null) return null;
    const entries = {};
    for (const [key, value] of Object.entries(snapshot.keys)) {
      if (key.startsWith("ht:") && typeof value === "string") entries[key] = value;
    }
    if (Object.keys(entries).length === 0) return null;
    return { savedAt: snapshot.savedAt ?? null, entries };
  } catch (error) {
    log(`No seed data: ${error.message}`);
    return null;
  }
}

function markSeedChecked() {
  if (fs.existsSync(SEED_MARKER)) return;
  writeJson(SEED_MARKER, { checkedAt: new Date().toISOString() });
}

function canConnect(port, timeoutMs = 600) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, "127.0.0.1");
  });
}

function canBind(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

function readPort() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PORT_FILE, "utf8"));
    const port = parsed.port;
    if (Number.isInteger(port) && port > 1024 && port < 65536) return port;
  } catch {
    // First launch, or a damaged file.
  }
  return null;
}

async function resolvePort() {
  const saved = readPort();
  if (saved !== null) {
    if (await canBind(saved)) return saved;
    throw new Error(
      `NutriTrack's local port (${saved}) is already in use by another application.\n\n` +
        `Close that application and open NutriTrack again. The app keeps the same port on purpose, ` +
        `because a different port would make the existing data look empty.`
    );
  }

  for (const port of PORT_CANDIDATES) {
    if (await canBind(port)) {
      writeJson(PORT_FILE, { port, chosenAt: new Date().toISOString() });
      return port;
    }
  }
  throw new Error("No free local port is available for NutriTrack on this computer.");
}

function readLanState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(LAN_FILE, "utf8"));
    return {
      enabled: parsed.enabled === true,
      lanToken: typeof parsed.lanToken === "string" ? parsed.lanToken : null,
      hostToken: typeof parsed.hostToken === "string" ? parsed.hostToken : null,
    };
  } catch {
    return { enabled: false, lanToken: null, hostToken: null };
  }
}

function ensureLanTokens() {
  if (!lanState.lanToken) lanState.lanToken = crypto.randomUUID().replace(/-/g, "");
  if (!lanState.hostToken) lanState.hostToken = crypto.randomUUID().replace(/-/g, "");
}

function writeLanState() {
  writeJson(LAN_FILE, lanState);
}

function appUrlWithHost(whenEnabled) {
  if (!whenEnabled) return appOrigin;
  // The page moves this secret into a cookie and strips it from the address bar.
  return `${appOrigin}/#host=${encodeURIComponent(lanState.hostToken)}`;
}

function waitForPort(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve) => {
    const attempt = async () => {
      if (await canConnect(port, 400)) return resolve(true);
      if (Date.now() - started > timeoutMs) return resolve(false);
      setTimeout(attempt, 150);
    };
    void attempt();
  });
}

function tail(file, lines = 40) {
  try {
    return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
  } catch {
    return "";
  }
}

function probeHttp(url, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const request = require("node:http").get(url, { timeout: timeoutMs }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.once("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.once("error", () => resolve(false));
  });
}

async function waitForHttp(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await probeHttp(url)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function loadApp(win, url, attempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await win.loadURL(url);
      return;
    } catch (error) {
      lastError = error;
      log(`Page load attempt ${attempt} failed: ${error.message}`);
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  throw lastError;
}

function startServer(port) {
  const entry = path.join(SERVER_DIR, "server.js");
  if (!fs.existsSync(entry)) throw new Error(`Server file not found: ${entry}`);

  fs.appendFileSync(path.join(LOG_DIR, "server.log"), `\n=== ${new Date().toISOString()} ===\n`);
  const out = fs.openSync(path.join(LOG_DIR, "server.log"), "a");
  const err = fs.openSync(path.join(LOG_DIR, "server.err.log"), "a");

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: lanState.enabled ? "0.0.0.0" : "127.0.0.1",
    HT_DATA_DIR: DATA_DIR,
    NEXT_TELEMETRY_DISABLED: "1",
    // electron-builder drops a folder literally named node_modules from
    // extraResources, so the runtime dependencies are renamed on disk.
    NODE_PATH: path.join(SERVER_DIR, "runtime_modules"),
  };
  if (lanState.enabled) {
    env.HT_LAN_TOKEN = lanState.lanToken;
    env.HT_HOST_TOKEN = lanState.hostToken;
  }
  delete env.ELECTRON_NO_ATTACH_CONSOLE;

  serverProcess = spawn(process.execPath, [entry], {
    cwd: SERVER_DIR,
    env,
    stdio: ["ignore", out, err],
    windowsHide: true,
  });

  serverProcess.once("error", (error) => {
    log(`Server spawn error: ${error.message}`);
  });

  serverProcess.once("exit", (code, signal) => {
    log(`Server exited with code ${code} signal ${signal}`);
    if (quitting || serverRestarting) return;
    const detail = [tail(path.join(LOG_DIR, "server.err.log")), tail(path.join(LOG_DIR, "server.log"))].filter(Boolean).join("\n");
    dialog.showErrorBox(
      "NutriTrack could not start",
      `The local server stopped unexpectedly (code ${code ?? "?"}).\n\n${detail || `See the logs folder at ${LOG_DIR} for details.`}`
    );
    quitting = true;
    app.quit();
  });
}

async function stopServerForRestart() {
  serverRestarting = true;
  const child = serverProcess;
  serverProcess = null;
  if (!child) return;
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    child.once("exit", done);
    try {
      child.kill();
    } catch {
      done();
    }
    setTimeout(done, 4000);
  });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!(await canConnect(serverPort, 200))) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function restartServer() {
  await stopServerForRestart();
  startServer(serverPort);
  const ready = await waitForPort(serverPort, 45000);
  if (!ready) throw new Error(`The local server could not restart. See the logs folder at ${LOG_DIR} for details.`);
  await waitForHttp(`${appOrigin}/`, 15000);
  serverRestarting = false;
}

async function setLanSharing(enabled) {
  const previous = lanState.enabled;
  lanState.enabled = enabled;
  ensureLanTokens();
  writeLanState();
  try {
    await restartServer();
  } catch (error) {
    lanState.enabled = previous;
    writeLanState();
    try {
      await restartServer();
    } catch {
      // The UI reports the original failure; the logs keep the details.
    }
    throw error;
  }
  return { enabled, port: serverPort, hostToken: enabled ? lanState.hostToken : "" };
}

function readWindowState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(WINDOW_STATE, "utf8"));
    if (typeof parsed.width !== "number" || typeof parsed.height !== "number") return {};
    return parsed;
  } catch {
    return {};
  }
}

function visibleBounds(state) {
  if (typeof state.x !== "number" || typeof state.y !== "number") return state;
  const displays = require("electron").screen.getAllDisplays();
  const onScreen = displays.some((display) => {
    const area = display.workArea;
    return (
      state.x + 80 < area.x + area.width &&
      state.x + state.width - 80 > area.x &&
      state.y + 40 < area.y + area.height &&
      state.y + state.height - 40 > area.y
    );
  });
  if (onScreen) return state;
  const { x, y, ...rest } = state;
  return rest;
}

function saveWindowState(win) {
  try {
    const bounds = win.getNormalBounds();
    writeJson(WINDOW_STATE, {
      ...bounds,
      maximized: win.isMaximized(),
    });
  } catch {
    // A state write is a convenience, never a reason to fail a close.
  }
}

function createWindow() {
  const saved = visibleBounds(readWindowState());
  mainWindow = new BrowserWindow({
    width: saved.width ?? 1180,
    height: saved.height ?? 820,
    x: saved.x,
    y: saved.y,
    minWidth: 900,
    minHeight: 620,
    show: false,
    title: APP_NAME,
    icon: ICON_FILE,
    backgroundColor: "#060a10",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadFile(SPLASH_FILE);
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (saved.maximized) mainWindow.maximize();
  });

  mainWindow.on("close", () => saveWindowState(mainWindow));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (appOrigin && url.startsWith(appOrigin)) return;
    event.preventDefault();
    if (url.startsWith("http://") || url.startsWith("https://")) void shell.openExternal(url);
  });

  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  mainWindow.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || !appOrigin || !url.startsWith(appOrigin)) return;
    // The boot sequence retries a failed first paint. Only the final failure is
    // shown to the user, by boot() itself.
    log(`Page failed to load: ${code} ${description} ${url}`);
  });
}

function installMenu() {
  Menu.setApplicationMenu(null);
}

function installContextMenu(win) {
  win.webContents.on("context-menu", (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { role: "undo", label: "Undo" },
        { role: "redo", label: "Redo" },
        { type: "separator" },
        { role: "cut", label: "Cut" },
        { role: "copy", label: "Copy" },
        { role: "paste", label: "Paste" },
        { role: "selectAll", label: "Select All" }
      );
    } else if (params.selectionText.trim().length > 0) {
      template.push({ role: "copy", label: "Copy" });
    }
    if (template.length > 0) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

function installPermissions() {
  const allowed = new Set(["notifications", "clipboard-sanitized-write"]);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed.has(permission));
}

async function boot() {
  ensureDirectories();
  migrateLegacyData();
  seedPayload = loadSeedPayload();
  installPermissions();
  installMenu();

  createWindow();
  installContextMenu(mainWindow);

  try {
    lanState = readLanState();
    ensureLanTokens();
    writeLanState();

    serverPort = await resolvePort();
    // A literal address skips the IPv6 first lookup for `localhost`, which can
    // delay the first paint by seconds on Windows.
    appOrigin = `http://127.0.0.1:${serverPort}`;
    log(`Starting server on ${appOrigin}${lanState.enabled ? " (phone pairing on)" : ""}`);
    startServer(serverPort);

    const ready = await waitForPort(serverPort, 45000);
    if (!ready) {
      const detail = [tail(path.join(LOG_DIR, "server.err.log")), tail(path.join(LOG_DIR, "server.log"))].filter(Boolean).join("\n");
      throw new Error(`The local server did not start within 45 seconds.\n\n${detail}`);
    }
    // The socket can accept before the page route answers; give the first
    // render a moment, then let loadApp retry if the very first paint races it.
    await waitForHttp(`${appOrigin}/`, 15000);

    log(`Server ready at ${appOrigin}`);
    await loadApp(mainWindow, appUrlWithHost(lanState.enabled));
  } catch (error) {
    log(`Boot failed: ${error.stack ?? error.message}`);
    dialog.showErrorBox("NutriTrack could not start", error.message);
    quitting = true;
    app.quit();
  }
}

ipcMain.on("ht:origin", (event) => {
  event.returnValue = appOrigin;
});

ipcMain.on("ht:seed", (event) => {
  event.returnValue = seedPayload;
});

ipcMain.on("ht:seed-applied", (_event, count) => {
  log(`Seeded ${count} localStorage keys from the disk backup`);
  seedPayload = null;
  markSeedChecked();
});

ipcMain.on("ht:seed-checked", () => {
  seedPayload = null;
  markSeedChecked();
});

ipcMain.handle("ht:lan-get", () => ({ enabled: lanState.enabled, port: serverPort }));

ipcMain.handle("ht:lan-set", async (_event, enabled) => {
  if (typeof enabled !== "boolean") throw new Error("Expected true or false.");
  log(`Phone pairing ${enabled ? "on" : "off"} requested`);
  return setLanSharing(enabled);
});

function stopServer() {
  if (!serverProcess) return;
  try {
    serverProcess.kill();
  } catch {
    // Already gone.
  }
  serverProcess = null;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(APPLET_ID);

  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on("before-quit", () => {
    quitting = true;
  });

  app.on("will-quit", () => {
    stopServer();
  });

  app.on("window-all-closed", () => {
    app.quit();
  });

  app.whenReady().then(boot);
}
