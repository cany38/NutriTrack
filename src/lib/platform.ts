/**
 * Which app is running this code.
 *
 * The web build sits behind the local server; the Android build is a standalone
 * WebView that answers its own `/api/` calls and has no project folder behind
 * it. The mobile entry marks the document, so shared code can tell the two
 * apart without importing Capacitor.
 */

export type AppPlatform = "web" | "android";

export function currentPlatform(): AppPlatform {
  if (typeof document === "undefined") return "web";
  return document.documentElement.dataset.platform === "android" ? "android" : "web";
}

/** True when this device has no server behind it and must pair to reach one. */
export function isStandalone(): boolean {
  return currentPlatform() === "android";
}