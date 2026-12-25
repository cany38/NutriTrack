import { describe, expect, it } from "vitest";
import { isLocalSameOriginRequest } from "./local-request";

function request(headers: Record<string, string>): Request {
  return new Request("http://localhost:3000/api/backup", { headers });
}

describe("isLocalSameOriginRequest", () => {
  it("accepts the app's own tab on a loopback host", () => {
    expect(isLocalSameOriginRequest(request({ host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isLocalSameOriginRequest(request({ host: "127.0.0.1:3000" }))).toBe(true);
    expect(isLocalSameOriginRequest(request({ host: "[::1]:3000", origin: "http://[::1]:3000" }))).toBe(true);
  });

  it("rejects another device on the network", () => {
    expect(isLocalSameOriginRequest(request({ host: "192.168.1.20:3000" }))).toBe(false);
  });

  it("rejects a rebound domain that resolves to this machine", () => {
    expect(isLocalSameOriginRequest(request({ host: "evil.example:3000", origin: "http://evil.example:3000" }))).toBe(false);
  });

  it("rejects a request sent by another website", () => {
    expect(isLocalSameOriginRequest(request({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
    expect(isLocalSameOriginRequest(request({ host: "localhost:3000", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isLocalSameOriginRequest(request({ host: "localhost:3000", origin: "null" }))).toBe(false);
  });

  it("rejects a request without a host", () => {
    expect(isLocalSameOriginRequest(new Request("http://localhost:3000/api/backup"))).toBe(false);
  });
});
