import { describe, expect, it, vi } from "vitest";
import { BACKUP_VERSION } from "@/lib/backup";

const files = new Map<string, string>();
let lanEnabled = false;

vi.mock("./native", () => ({
  BACKUP_DIR: "backups",
  SYNC_DIR: "sync",
  SYNC_EXPORT_FILE: "sync/export.json",
  SYNC_INCOMING_FILE: "sync/incoming.ndjson",
  native: {
    readFile: vi.fn(async ({ path }: { path: string }) => ({ text: files.get(path) ?? null })),
    writeFile: vi.fn(async ({ path, text }: { path: string; text: string }) => {
      files.set(path, text);
      return { ok: true };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => {
      files.delete(path);
      return { ok: true };
    }),
    listDir: vi.fn(async ({ path }: { path: string }) => ({
      names: [...files.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => k.slice(path.length + 1)),
    })),
    takeFile: vi.fn(async () => ({ text: null })),
    lanStatus: vi.fn(async () => ({
      enabled: lanEnabled,
      port: 3411,
      address: "192.168.1.50",
      token: "secret-token",
      pairingUrl: lanEnabled ? "http://192.168.1.50:3411#pair=secret-token" : null,
    })),
    lanServer: vi.fn(async ({ enabled }: { enabled: boolean }) => {
      lanEnabled = enabled;
      return {
        enabled: lanEnabled,
        port: 3411,
        address: "192.168.1.50",
        token: "secret-token",
        pairingUrl: lanEnabled ? "http://192.168.1.50:3411#pair=secret-token" : null,
      };
    }),
  },
}));

vi.mock("./sync-lan", () => ({
  refreshLanSync: vi.fn(async () => undefined),
}));

import { handleLocalApi, unpackLanStatus } from "./api";

describe("mobile local API bridge", () => {
  it("unwraps backup GET and POST responses with real HTTP status codes", async () => {
    files.clear();
    const emptyRes = await handleLocalApi(new Request("http://localhost/api/backup"));
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ snapshot: null, summary: null, history: [] });

    const snapshot = {
      version: BACKUP_VERSION,
      savedAt: "2026-12-25T10:00:00.000Z",
      keys: {
        "ht:profiles": JSON.stringify([{ id: "p1" }]),
        "ht:entries:p1": JSON.stringify([{ id: "e1" }]),
      },
    };
    const saveRes = await handleLocalApi(
      new Request("http://localhost/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot, force: false }),
      }),
    );
    expect(saveRes.status).toBe(200);
    const saved = await saveRes.json();
    expect(saved.savedAt).toBe(snapshot.savedAt);
    expect(saved.summary.profileCount).toBe(1);

    const getRes = await handleLocalApi(new Request("http://localhost/api/backup"));
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json();
    expect(fetched.snapshot).toEqual(snapshot);

    // Posting an empty snapshot must return HTTP 409, not 200.
    const wipeRes = await handleLocalApi(
      new Request("http://localhost/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snapshot: { version: BACKUP_VERSION, savedAt: "2026-12-25T11:00:00.000Z", keys: { "ht:profiles": "[]" } },
          force: false,
        }),
      }),
    );
    expect(wipeRes.status).toBe(409);
  });

  it("handles LAN server toggle and pairing status cleanly", async () => {
    lanEnabled = false;
    const toggleRes = await handleLocalApi(
      new Request("http://localhost/api/lan-server", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      }),
    );
    expect(toggleRes.status).toBe(200);
    const toggled = await toggleRes.json();
    expect(toggled.enabled).toBe(true);
    expect(toggled.pairingUrl).toBe("http://192.168.1.50:3411#pair=secret-token");

    const pairRes = await handleLocalApi(new Request("http://localhost/api/sync/pair"));
    expect(pairRes.status).toBe(200);
    expect(await pairRes.json()).toEqual({
      lan: true,
      token: "secret-token",
      urls: ["http://192.168.1.50:3411#pair=secret-token"],
    });
  });

  it("unpacks legacy wrapped Java plugin status objects too", () => {
    const unpacked = unpackLanStatus({
      status: 200,
      body: JSON.stringify({ enabled: true, port: 3411, address: "192.168.1.50", token: "abc", pairingUrl: "http://192.168.1.50:3411#pair=abc" }),
    });
    expect(unpacked.status).toBe(200);
    expect("enabled" in unpacked.data && unpacked.data.enabled).toBe(true);
  });
});
