import { hostOnlyBody, isHostRequest } from "@/lib/host-access";
import { pairingUrls, serverPort } from "@/lib/sync-hub";

export const runtime = "nodejs";

/**
 * The pairing line, for the browser on this computer to show and hand over.
 *
 * Host only: the pairing token is what lets a device into the sync service, so
 * it must not be readable by a phone that has not been paired yet.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isHostRequest(request)) {
    return Response.json(hostOnlyBody(), { status: 403 });
  }
  const token = process.env.HT_LAN_TOKEN;
  if (!token) {
    return Response.json({ lan: false, token: null, urls: [] });
  }
  return Response.json({ lan: true, token, urls: pairingUrls(token, serverPort(request)) });
}