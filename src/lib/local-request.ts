const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Cookie carrying the host secret the launcher hands to this computer's browser. */
export const HOST_COOKIE_NAME = "ht_host";

function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Whether a request was made by this machine's own browser tab.
 *
 * This is browser protection, not network isolation: a client other than a
 * browser chooses its own Host header, and Next fills `x-forwarded-for` only when
 * the client left it out. Keeping other devices away is the job of the
 * `-H 127.0.0.1` binding in package.json. What this check does stop is DNS
 * rebinding (the Host check) and another website open in the same browser
 * reading or writing over the backup (the Origin and Fetch Metadata checks).
 */
export function isLocalSameOriginRequest(request: Request): boolean {
  const host = request.headers.get("host");
  const hostname = host ? hostnameOf(host) : null;
  if (!host || !hostname || !(LOOPBACK_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost"))) return false;

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;

  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
