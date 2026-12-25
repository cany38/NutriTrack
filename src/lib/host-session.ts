import { HOST_COOKIE_NAME } from "./local-request";

/** Sets the host cookie directly (used when Electron toggles phone pairing in place). */
export function setHostSession(token: string): void {
  if (typeof document === "undefined" || !token) return;
  document.cookie = `${HOST_COOKIE_NAME}=${encodeURIComponent(token)}; path=/; SameSite=Strict`;
}

/** Clears the host cookie when phone pairing is turned off. */
export function clearHostSession(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${HOST_COOKIE_NAME}=; path=/; max-age=0; SameSite=Strict`;
}

/**
 * Hands this browser the rights that belong to the computer it is running on.
 *
 * In LAN mode the server cannot tell a request from this machine apart from one
 * sent by a phone that only pretends, so the launcher opens the app with the
 * host secret in the address bar fragment. The fragment never reaches the
 * network, and this moves it into a cookie the app then sends back.
 */
export function ensureHostSession(): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const token = params.get("host");
  if (!token) return;
  setHostSession(token);
  params.delete("host");
  const rest = params.toString();
  const suffix = rest ? `#${rest}` : "";
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${suffix}`);
}