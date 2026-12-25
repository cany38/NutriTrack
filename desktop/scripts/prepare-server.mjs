import fs from "node:fs";
import path from "node:path";

/**
 * Copies only the files the production server needs out of the Next standalone
 * output. The build also traces `data/` (the old backups, including API keys)
 * and `src/`; those must never enter an installer.
 */
const root = path.resolve(import.meta.dirname, "..", "..");
const standalone = path.join(root, ".next", "standalone");
const target = path.join(root, "desktop", "server");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  throw new Error(".next/standalone/server.js is missing. Run the Next build first.");
}

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

for (const file of ["server.js", "package.json"]) {
  fs.copyFileSync(path.join(standalone, file), path.join(target, file));
}

fs.cpSync(path.join(standalone, "node_modules"), path.join(target, "runtime_modules"), { recursive: true });
fs.cpSync(path.join(standalone, ".next"), path.join(target, ".next"), { recursive: true });
fs.cpSync(path.join(root, ".next", "static"), path.join(target, ".next", "static"), { recursive: true });
fs.cpSync(path.join(root, "public"), path.join(target, "public"), { recursive: true });

for (const forbidden of ["data", "src"]) {
  fs.rmSync(path.join(target, forbidden), { recursive: true, force: true });
}

for (const file of fs.readdirSync(target)) {
  if (file.startsWith(".env")) fs.rmSync(path.join(target, file), { force: true });
}

const mustExist = [
  path.join(target, "server.js"),
  path.join(target, "runtime_modules", "next", "package.json"),
  path.join(target, ".next", "BUILD_ID"),
  path.join(target, ".next", "static"),
  path.join(target, "public", "logo.jpg"),
];
for (const file of mustExist) {
  if (!fs.existsSync(file)) throw new Error(`Prepared server is missing ${file}`);
}
if (fs.existsSync(path.join(target, "data")) || fs.existsSync(path.join(target, "src"))) {
  throw new Error("Prepared server still contains private build folders.");
}

function size(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? size(full) : fs.statSync(full).size;
  }
  return total;
}

console.log(`Prepared server at ${target} (${(size(target) / 1024 / 1024).toFixed(1)} MB)`);
