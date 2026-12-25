import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "../app/globals.css";
import Home from "../app/page";
import { installRuntimeFetch } from "./bootstrap";
import { installLanSync } from "./sync-lan";

// Marks the document before anything reads the platform, so the shared code
// sees a standalone device and answers its own routes instead of expecting a
// server.
document.documentElement.dataset.platform = "android";

installRuntimeFetch();
installLanSync();

const root = document.getElementById("root");
if (!root) throw new Error("NutriTrack root element is missing.");

createRoot(root).render(
  <StrictMode>
    <Home />
  </StrictMode>,
);