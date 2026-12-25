import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The desktop shell runs the production server from an unpacked folder, so it
  // needs the traced standalone output. A normal web build keeps `next start`
  // working, so the mode is opt in through the desktop build script.
  output: process.env.HT_STANDALONE === "1" ? "standalone" : undefined,
  turbopack: {
    root: path.dirname(fileURLToPath(import.meta.url)),
  },
};

export default nextConfig;
