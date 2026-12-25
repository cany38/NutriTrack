/**
 * The small control surface the desktop shell exposes to the page.
 *
 * The web build has no bridge, so every consumer must treat this as optional.
 * The shell can turn phone pairing on and off, which restarts its local server
 * in LAN mode with fresh host and sync tokens.
 */

export interface DesktopLanState {
  enabled: boolean;
  port: number;
  /** Present when pairing was turned on. The page puts it in the URL fragment. */
  hostToken: string;
}

interface NutriTrackDesktopBridge {
  isDesktop: true;
  getLanSharing(): Promise<{ enabled: boolean; port: number }>;
  setLanSharing(enabled: boolean): Promise<DesktopLanState>;
}

declare global {
  interface Window {
    nutritrackDesktop?: NutriTrackDesktopBridge;
  }
}

export function desktopBridge(): NutriTrackDesktopBridge | null {
  if (typeof window === "undefined") return null;
  return window.nutritrackDesktop ?? null;
}

export function isDesktopApp(): boolean {
  return desktopBridge() !== null;
}

export function setDesktopLanSharing(enabled: boolean): Promise<DesktopLanState> {
  const bridge = desktopBridge();
  if (!bridge) return Promise.reject(new Error("Desktop bridge is unavailable."));
  return bridge.setLanSharing(enabled);
}
