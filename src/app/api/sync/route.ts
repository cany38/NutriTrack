import { isSyncRequest, syncDeniedBody } from "@/lib/host-access";
import { mergeHubRecords, readHubRecords } from "@/lib/sync-hub";
import { SYNC_VERSION, isValidRecord, type SyncRecord } from "@/lib/sync";

export const runtime = "nodejs";

const MAX_RECORDS_PER_CALL = 20_000;

function isTrustedSyncOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    if (url.protocol === "capacitor:" && url.hostname === "localhost") return true;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host === "::1" || host.endsWith(".localhost")) return true;
    const parts = host.split(".");
    if (parts.length !== 4) return false;
    const octets = parts.map((part) => Number(part));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    if (octets[0] === 127 || octets[0] === 10) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
  } catch {
    return false;
  }
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!isTrustedSyncOrigin(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin!,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-sync-token",
    Vary: "Origin",
  };
}

function jsonWithCors(request: Request, body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders(request) });
}

function denial(request: Request): Response | null {
  if (isSyncRequest(request)) return null;
  return jsonWithCors(request, syncDeniedBody(), 403);
}

/** Preflight for another device's desktop app syncing directly over the local network. */
export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** The whole merged state, for a device that wants to catch up. */
export async function GET(request: Request): Promise<Response> {
  const rejection = denial(request);
  if (rejection) return rejection;
  return jsonWithCors(request, { version: SYNC_VERSION, records: await readHubRecords() });
}

/**
 * Accepts a device's records and answers with the merged state.
 *
 * One round trip per sync: what comes back is everything the hub knows, which
 * the caller merges into its own store. The merge is commutative, so two
 * devices syncing at the same moment still converge once both have seen the
 * other's answer.
 */
export async function POST(request: Request): Promise<Response> {
  const rejection = denial(request);
  if (rejection) return rejection;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonWithCors(request, { error: "The sync payload was not readable JSON.", code: "BAD_BODY" }, 400);
  }
  const records = (payload as { records?: unknown } | null)?.records;
  if (!Array.isArray(records)) {
    return jsonWithCors(request, { error: "The sync payload carried no records list.", code: "BAD_BODY" }, 400);
  }
  if (records.length > MAX_RECORDS_PER_CALL) {
    return jsonWithCors(request, { error: "Too many records in one sync.", code: "BAD_BODY" }, 413);
  }

  const incoming: SyncRecord[] = records.filter(isValidRecord);
  const merged = await mergeHubRecords(incoming);
  return jsonWithCors(request, { version: SYNC_VERSION, records: merged });
}