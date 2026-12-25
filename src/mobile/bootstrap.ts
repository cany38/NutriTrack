/**
 * `fetch` for a WebView that has no server behind it.
 *
 * Three kinds of call arrive here. A `/api/` path on this app's own origin runs
 * the same route handlers the local server would run, right in the WebView. An
 * absolute http(s) address goes out through the native plugin, which does the
 * request on Android's side: that is the only way to reach the paired hub or
 * Gemini without CORS, and it is where the cleartext policy is enforced.
 * Everything else, like the blob URL of a stored photo, stays with the
 * browser's own fetch.
 */

import { handleLocalApi } from "./api";
import { native } from "./native";

function inputUrl(input: RequestInfo | URL): URL {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return new URL(raw, globalThis.location?.href ?? "http://localhost/");
}

function inputMethod(input: RequestInfo | URL, init?: RequestInit): string {
  const method = init?.method ?? (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET");
  return method.toUpperCase();
}

function inputHeaders(input: RequestInfo | URL, init?: RequestInit): Headers {
  if (init?.headers) return new Headers(init.headers);
  if (typeof Request !== "undefined" && input instanceof Request) return new Headers(input.headers);
  return new Headers();
}

function headerRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, name) => {
    record[name] = value;
  });
  return record;
}

async function inputBody(input: RequestInfo | URL, init?: RequestInit): Promise<string | null> {
  const body = init?.body;
  if (body === undefined || body === null) {
    if (typeof Request !== "undefined" && input instanceof Request) return input.text();
    return null;
  }
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Blob) return body.text();
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  if (ArrayBuffer.isView(body)) return new TextDecoder().decode(body);
  throw new TypeError("Only text like bodies can cross into the app's native layer.");
}

function isLocalApi(url: URL): boolean {
  if (!url.pathname.startsWith("/api/")) return false;
  const here = globalThis.location;
  if (!here) return true;
  return url.origin === here.origin;
}

function responseJsonPolyfill(): void {
  const typed = Response as unknown as { json?: unknown };
  if (typeof typed.json === "function") return;
  Object.defineProperty(Response, "json", {
    configurable: true,
    value: (body: unknown, init?: ResponseInit) => {
      const headers = new Headers(init?.headers);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
      return new Response(JSON.stringify(body), { status: init?.status ?? 200, statusText: init?.statusText, headers });
    },
  });
}

export function createRuntimeFetch(realFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = inputUrl(input);
    const method = inputMethod(input, init);
    const headers = inputHeaders(input, init);

    if (isLocalApi(url)) {
      const body = method === "GET" || method === "HEAD" ? null : await inputBody(input, init);
      return handleLocalApi(new Request(url.href, { method, headers, body }));
    }

    if (url.protocol === "http:" || url.protocol === "https:") {
      const body = method === "GET" || method === "HEAD" ? null : await inputBody(input, init);
      const response = await native.request({ url: url.href, method, headers: headerRecord(headers), body });
      return new Response(response.body ?? null, { status: response.status, headers: response.headers ?? {} });
    }

    return realFetch(input, init);
  };
}

export function installRuntimeFetch(): void {
  responseJsonPolyfill();
  globalThis.fetch = createRuntimeFetch(globalThis.fetch.bind(globalThis));
}