import { describe, expect, it } from "vitest";
import { OPTIONS, GET } from "./route";

describe("/api/sync CORS policy", () => {
  it("allows CORS preflight from loopback and private LAN origins", async () => {
    const res = await OPTIONS(
      new Request("http://192.168.1.10:43117/api/sync", {
        method: "OPTIONS",
        headers: { origin: "http://127.0.0.1:43117" },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:43117");
    expect(res.headers.get("access-control-allow-headers")).toContain("x-sync-token");
  });

  it("does not grant CORS headers to public web origins", async () => {
    const res = await OPTIONS(
      new Request("http://192.168.1.10:43117/api/sync", {
        method: "OPTIONS",
        headers: { origin: "https://evil.example.com" },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("attaches CORS header on GET responses for trusted local origins", async () => {
    const res = await GET(
      new Request("http://127.0.0.1:43117/api/sync", {
        headers: { origin: "http://192.168.1.25:3000" },
      }),
    );
    expect(res.headers.get("access-control-allow-origin")).toBe("http://192.168.1.25:3000");
  });
});
