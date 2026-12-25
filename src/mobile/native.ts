/**
 * The one door out of the WebView.
 *
 * On the phone there is no local server: `/api/*` calls are answered by code
 * running in the WebView itself, and anything that really needs the network
 * or the filesystem goes through the NutriTrack plugin. This file is the whole
 * typed contract with that Java side, so the rest of the app never imports
 * Capacitor directly.
 */

import { registerPlugin } from "@capacitor/core";

export interface NativeHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface NativeHttpResponse {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

export interface LanServerStatus {
  enabled: boolean;
  port: number;
  address: string | null;
  token: string | null;
  /** `http://address:port#pair=token`, the line the other device pastes. */
  pairingUrl: string | null;
}

export interface NutriTrackNative {
  /** Proxies one http(s) request. Cleartext only to trusted local addresses. */
  request(call: NativeHttpRequest): Promise<NativeHttpResponse>;
  readFile(call: { path: string }): Promise<{ text: string | null }>;
  /**
   * Reads a file and empties it in one step. The sync inbox is read and cleared
   * by two sides at once, so the drain needs the pair to be atomic on the Java
   * side or a payload that arrived mid drain would be wiped unread.
   */
  takeFile(call: { path: string }): Promise<{ text: string | null }>;
  writeFile(call: { path: string; text: string }): Promise<{ ok: boolean }>;
  appendLine(call: { path: string; text: string }): Promise<{ ok: boolean }>;
  listDir(call: { path: string }): Promise<{ names: string[] }>;
  deleteFile(call: { path: string }): Promise<{ ok: boolean }>;
  lanServer(call: { enabled: boolean }): Promise<LanServerStatus>;
  lanStatus(): Promise<LanServerStatus>;
  addListener(event: "lanIncoming", callback: () => void): Promise<{ remove: () => void }>;
}

export const native = registerPlugin<NutriTrackNative>("NutriTrack");

/** The app's own storage folder names. Paths given to the plugin stay inside it. */
export const BACKUP_DIR = "backups";
export const SYNC_DIR = "sync";
export const SYNC_EXPORT_FILE = "sync/export.json";
export const SYNC_INCOMING_FILE = "sync/incoming.ndjson";