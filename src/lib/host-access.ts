/**
 * Who is allowed to call the local API.
 *
 * Without LAN mode the server binds loopback only, so every request that
 * arrives is local by construction and nothing needs checking. With LAN mode
 * on the socket is open to the network, and then a request header cannot decide
 * who is sitting at this computer: the Host header is written by the client,
 * and `x-forwarded-for` is whatever the caller chose. So host rights need a
 * secret only the launcher hands to the browser it opens on this machine, in a
 * cookie. A paired phone never sees it: the pairing line carries the pairing
 * token alone, which only buys the sync service.
 */

import { HOST_COOKIE_NAME, isLocalSameOriginRequest } from "./local-request";
import { isStandalone } from "./platform";

export interface CookieReader {
  get(name: string): string | undefined;
}

/**
 * `process.env` on the server, nothing in the WebView bundle. The mobile build
 * runs the same route handlers in the browser, where `process` is not defined
 * at all, and a missing default there would throw before any check ran.
 */
function runtimeEnv(): Record<string, string | undefined> {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

export function readCookies(request: Request): CookieReader {
  const header = request.headers.get("cookie") ?? "";
  const jar = new Map<string, string>();
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    jar.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return { get: (name) => jar.get(name) };
}

/** True when the socket is reachable from the network. */
export function lanModeEnabled(env: Record<string, string | undefined> = runtimeEnv()): boolean {
  return Boolean(env.HT_LAN_TOKEN);
}

/**
 * Whether this request may use the whole app: the Gemini routes, the disk
 * backup, and the pairing line.
 */
export function isHostRequest(request: Request, env: Record<string, string | undefined> = runtimeEnv()): boolean {
  if (!lanModeEnabled(env)) return true;
  const hostToken = env.HT_HOST_TOKEN;
  // LAN mode without a host token: nobody gets host rights, the local browser
  // included. Fail closed rather than fall back to a spoofable header.
  if (!hostToken) return false;
  return readCookies(request).get(HOST_COOKIE_NAME) === hostToken;
}

/** Whether this request may use the sync service. */
export function isSyncRequest(request: Request, env: Record<string, string | undefined> = runtimeEnv()): boolean {
  if (isHostRequest(request, env)) return true;
  const token = env.HT_LAN_TOKEN;
  return Boolean(token) && request.headers.get("x-sync-token") === token;
}

/**
 * The check the app routes use. In local mode the socket is not reachable from
 * the network at all, so the same origin check is enough. In LAN mode the
 * request can come from anywhere, so only the host cookie counts. The Android
 * build answers its own routes inside the WebView with no socket at all, so
 * there is no caller to guard against and the gate passes.
 */
export function isTrustedLocalRequest(request: Request, env: Record<string, string | undefined> = runtimeEnv()): boolean {
  if (isStandalone()) return true;
  return lanModeEnabled(env) ? isHostRequest(request, env) : isLocalSameOriginRequest(request);
}

/** The 403 to return, or null when the request is allowed. */
export function localApiRejection(request: Request): Response | null {
  if (isTrustedLocalRequest(request)) return null;
  return Response.json(hostOnlyBody(), { status: 403 });
}

/** The 403 body every refused route answers with, so the UI can explain itself. */
export function hostOnlyBody(): { error: string; code: string } {
  return {
    error: "This action is only allowed from this computer. Open the app from the window the launcher started.",
    code: "HOST_ONLY",
  };
}

export function syncDeniedBody(): { error: string; code: string } {
  return {
    error: "The pairing token is missing or wrong. Pair again from the other device.",
    code: "BAD_TOKEN",
  };
}