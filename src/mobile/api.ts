/**
 * `/api/` on the phone, answered in the WebView.
 *
 * There is no server process on Android, so the same route handlers the local
 * server runs are dispatched here by path. The Gemini routes run as written;
 * the backup route swaps `node:fs` for the plugin files; the pairing routes
 * report the sharing service that Java runs instead of the Next server. The
 * sync service itself lives on the LAN socket, so a relative `/api/sync` that
 * reaches this screen is a mistake and says so.
 */

import { POST as analyzePost } from "@/app/api/analyze/route";
import { POST as recipePost } from "@/app/api/recipe/route";
import { POST as workoutPost } from "@/app/api/workout/route";
import { handleBackupGet, handleBackupPost, type BackupHandlerResult } from "@/lib/backup-service";

import { mobileBackupFiles } from "./backup-files";
import { native, type LanServerStatus } from "./native";
import { refreshLanSync } from "./sync-lan";

const GEMINI_ROUTES: Record<string, (request: Request) => Promise<Response>> = {
  "/api/analyze": analyzePost,
  "/api/recipe": recipePost,
  "/api/workout": workoutPost,
};

function respondBackup(result: BackupHandlerResult): Response {
  return Response.json(result.body, { status: result.status });
}

/** Handles both direct LanServerStatus objects and older HTTP-wrapped plugin responses. */
export function unpackLanStatus(raw: unknown): { status: number; data: LanServerStatus | { error: string } } {
  if (typeof raw === "object" && raw !== null && "body" in raw && typeof (raw as { body?: unknown }).body === "string") {
    const wrapped = raw as { status?: number; body: string };
    try {
      const parsed = JSON.parse(wrapped.body) as LanServerStatus | { error: string };
      return { status: typeof wrapped.status === "number" ? wrapped.status : 200, data: parsed };
    } catch {
      return { status: typeof wrapped.status === "number" ? wrapped.status : 500, data: { error: "Unreadable LAN server status." } };
    }
  }
  return { status: 200, data: raw as LanServerStatus };
}

export async function handleLocalApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  try {
    const gemini = GEMINI_ROUTES[method === "POST" ? path : ""];
    if (gemini) return await gemini(request);

    if (path === "/api/backup" && method === "GET") {
      return respondBackup(await handleBackupGet(mobileBackupFiles));
    }
    if (path === "/api/backup" && method === "POST") {
      // The same contract the web route enforces: JSON only.
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
        return Response.json({ error: "Expected JSON data." }, { status: 415 });
      }
      return respondBackup(await handleBackupPost(mobileBackupFiles, await request.text()));
    }

    // Same shape as the server route, so one sync panel reads both.
    if (path === "/api/sync/pair" && method === "GET") {
      const unpacked = unpackLanStatus(await native.lanStatus());
      if (unpacked.status >= 400 || !("enabled" in unpacked.data)) {
        return Response.json(unpacked.data, { status: unpacked.status >= 400 ? unpacked.status : 500 });
      }
      const status = unpacked.data;
      return Response.json({
        lan: status.enabled,
        token: status.token,
        urls: status.pairingUrl ? [status.pairingUrl] : [],
      });
    }

    if (path === "/api/lan-server" && method === "GET") {
      const unpacked = unpackLanStatus(await native.lanStatus());
      return Response.json(unpacked.data, { status: unpacked.status });
    }
    if (path === "/api/lan-server" && method === "POST") {
      const body: unknown = await request.json().catch(() => null);
      const enabled = (body as { enabled?: unknown } | null)?.enabled;
      if (typeof enabled !== "boolean") {
        return Response.json({ error: "Expected { enabled: true } or { enabled: false }." }, { status: 400 });
      }
      const unpacked = unpackLanStatus(await native.lanServer({ enabled }));
      if (unpacked.status >= 400) {
        return Response.json(unpacked.data, { status: unpacked.status });
      }
      // Turning sharing on must serve the current data, not last session's.
      if (enabled) await refreshLanSync();
      return Response.json(unpacked.data, { status: unpacked.status });
    }

    return Response.json(
      { error: "This screen has no sync service. Pair with the other device, or turn on sharing in the sync panel." },
      { status: 404 },
    );
  } catch (cause) {
    return Response.json({ error: cause instanceof Error ? cause.message : "The request failed." }, { status: 500 });
  }
}