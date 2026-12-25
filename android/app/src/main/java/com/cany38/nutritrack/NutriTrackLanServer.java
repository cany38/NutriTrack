package com.cany38.nutritrack;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lets this phone be the peer in a sync instead of only the one that dials out.
 *
 * The web app answers its own {@code /api/} calls inside the WebView, which no
 * other device can reach. This is the missing half: a small HTTP server on the
 * phone's own sync files, speaking exactly the wire the desktop hub speaks, so
 * the computer's existing sync client can pair with this phone and both
 * directions work with no new code over there.
 *
 * What is deliberately NOT here:
 *
 *  No merging. Records arrive as one JSON line in the inbox and leave from the
 *  export file. What those bytes mean is decided by the web app on this phone,
 *  which drains the inbox through the shared merge and republishes the export.
 *  Java moves bytes only.
 *
 *  No host rights. This is the paired device half of the sync service and
 *  nothing more, so there is nothing here to escalate into.
 *
 *  No connections from outside a trusted network. A peer is accepted only when
 *  its address is loopback, RFC1918 or Tailscale's 100.64.0.0/10, the same
 *  rule {@link NutriTrackPlugin} enforces outbound. On a cafe network the
 *  socket is open but every foreign peer is dropped before a header is read.
 *
 *  No pairing without the token. It is generated once per install, kept in
 *  private preferences and shown only on this phone's own sync panel.
 *  {@code /api/server} answers unauthenticated because the other device probes
 *  it for reachability and it discloses nothing.
 */
final class NutriTrackLanServer {
    /** 3000 is the desktop server's; the phone takes its own range on top. */
    static final int PREFERRED_PORT = 3411;
    private static final int PORT_ATTEMPTS = 8;
    private static final int BACKLOG = 16;
    private static final int SOCKET_TIMEOUT_MS = 20_000;
    private static final int MAX_REQUEST_LINE = 8 * 1024;
    private static final int MAX_HEADERS = 48;
    private static final long MAX_POST_BYTES = 256L * 1024 * 1024;

    private static final String PREFS = "nutritrack-lan-server";
    private static final String KEY_TOKEN = "token";

    /** The files the shared sync glue keeps current, relative to the app's own storage. */
    private static final String EXPORT_FILE = "sync/export.json";
    private static final String INCOMING_FILE = "sync/incoming.ndjson";

    private NutriTrackLanServer() {}

    private static ServerSocket listener;
    private static ExecutorService workers;
    private static Thread acceptor;
    private static volatile Context appContext;
    private static volatile String token;
    private static volatile long startedAt;
    private static volatile int port;

    static synchronized boolean isRunning() {
        return listener != null && !listener.isClosed();
    }

    /**
     * Opens the socket. Throws when no port in the range is free, so the sync
     * panel can say why instead of showing a switch that silently did nothing.
     */
    static synchronized void start(Context context) throws IOException {
        if (isRunning()) return;
        appContext = context.getApplicationContext();
        token = ensureToken(appContext);

        IOException last = null;
        for (int offset = 0; offset < PORT_ATTEMPTS; offset++) {
            int candidate = PREFERRED_PORT + offset;
            try {
                ServerSocket socket = new ServerSocket();
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress((InetAddress) null, candidate), BACKLOG);
                listener = socket;
                port = candidate;
                last = null;
                break;
            } catch (IOException error) {
                last = error;
            }
        }
        if (listener == null) {
            throw last == null ? new IOException("No free port.") : last;
        }

        startedAt = System.currentTimeMillis();
        workers = Executors.newFixedThreadPool(4);
        ServerSocket bound = listener;
        acceptor = new Thread(() -> accept(bound), "nutritrack-lan-server");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    static synchronized void stop() {
        ServerSocket socket = listener;
        listener = null;
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // Closing is best effort; the acceptor loop ends either way.
            }
        }
        if (workers != null) {
            workers.shutdownNow();
            workers = null;
        }
        acceptor = null;
        startedAt = 0;
        port = 0;
    }

    /**
     * What the sync panel renders: on or off, the address, the pairing line.
     * The token is read even while sharing is off so the line is stable.
     */
    static synchronized JSONObject status(Context context) throws JSONException {
        boolean running = isRunning();
        String address = lanAddress();
        String pairingToken = ensureToken(context.getApplicationContext());
        JSONObject out = new JSONObject();
        out.put("enabled", running);
        out.put("port", running ? port : PREFERRED_PORT);
        out.put("address", address == null ? JSONObject.NULL : address);
        out.put("token", pairingToken);
        out.put("pairingUrl", running && address != null
                ? "http://" + address + ":" + port + "#pair=" + pairingToken
                : JSONObject.NULL);
        return out;
    }

    /**
     * This phone's address on the local network.
     *
     * Only an address a peer would accept over cleartext counts, which rules
     * out a carrier's public address: a phone on mobile data has no business
     * advertising itself as a sync partner.
     */
    static String lanAddress() {
        try {
            List<NetworkInterface> interfaces = Collections.list(NetworkInterface.getNetworkInterfaces());
            String fallback = null;
            for (NetworkInterface candidate : interfaces) {
                if (!candidate.isUp() || candidate.isLoopback()) continue;
                for (InetAddress address : Collections.list(candidate.getInetAddresses())) {
                    if (address.isLoopbackAddress()) continue;
                    String host = address.getHostAddress();
                    if (host == null || host.contains(":")) continue;
                    if (!isTrustworthyCleartextHost(host)) continue;
                    String name = candidate.getName() == null ? "" : candidate.getName().toLowerCase(Locale.ROOT);
                    // Wi-Fi first; a hotspot interface is the fallback, which
                    // is what the other device sees when this one is sharing.
                    if (name.startsWith("wlan")) return host;
                    if (fallback == null) fallback = host;
                }
            }
            return fallback;
        } catch (Exception error) {
            return null;
        }
    }

    /**
     * Cleartext is only ever allowed to addresses that stay inside a trusted
     * network: loopback, the RFC1918 private ranges and Tailscale's CGNAT
     * block (100.64.0.0/10, whose traffic WireGuard encrypts anyway). Public
     * hosts must use https. Hostnames are refused over http on purpose: a name
     * could resolve to anything, on any network.
     */
    static boolean isTrustworthyCleartextHost(String host) {
        if (host == null) return false;
        String literal = host.startsWith("[") && host.endsWith("]")
                ? host.substring(1, host.length() - 1)
                : host;
        if ("::1".equals(literal) || "localhost".equalsIgnoreCase(literal)) return true;
        String[] parts = literal.split("\\.");
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        for (int index = 0; index < 4; index++) {
            try {
                octets[index] = Integer.parseInt(parts[index]);
            } catch (NumberFormatException error) {
                return false;
            }
            if (octets[index] < 0 || octets[index] > 255) return false;
        }
        if (octets[0] == 127) return true;
        if (octets[0] == 10) return true;
        if (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) return true;
        if (octets[0] == 192 && octets[1] == 168) return true;
        // Tailscale: 100.64.0.0 to 100.127.255.255.
        return octets[0] == 100 && octets[1] >= 64 && octets[1] <= 127;
    }

    /** Generated once per install and kept private; never leaves this phone. */
    private static synchronized String ensureToken(Context context) {
        if (token != null && !token.isEmpty()) return token;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String stored = prefs.getString(KEY_TOKEN, "");
        if (stored.length() >= 16) {
            token = stored;
            return token;
        }
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        String fresh = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        prefs.edit().putString(KEY_TOKEN, fresh).apply();
        token = fresh;
        return fresh;
    }

    private static void accept(ServerSocket socket) {
        while (!socket.isClosed()) {
            Socket client;
            try {
                client = socket.accept();
            } catch (IOException error) {
                return; // Closed by stop(), or the interface went away.
            }
            ExecutorService pool = workers;
            if (pool == null) {
                closeQuietly(client);
                return;
            }
            try {
                pool.execute(() -> handle(client));
            } catch (RuntimeException rejected) {
                closeQuietly(client);
            }
        }
    }

    private static void handle(Socket client) {
        try {
            InetAddress peer = client.getInetAddress();
            String host = peer == null ? null : peer.getHostAddress();
            // Dropped before a byte is read: an address outside the trusted
            // ranges never gets to try tokens against us.
            if (host == null || !isTrustworthyCleartextHost(host)) return;

            client.setSoTimeout(SOCKET_TIMEOUT_MS);
            client.setTcpNoDelay(true);
            InputStream input = client.getInputStream();
            OutputStream output = new BufferedOutputStream(client.getOutputStream(), 32 * 1024);

            String requestLine = readLine(input);
            if (requestLine == null) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                writeError(output, 400, "Invalid request.", null);
                return;
            }
            String method = parts[0].toUpperCase(Locale.ROOT);
            String target = parts[1];

            Map<String, String> headers = readHeaders(input);
            if (headers == null) {
                writeError(output, 431, "Headers too large.", null);
                return;
            }
            String origin = trustedOrigin(headers.get("origin"));
            if (method.equals("OPTIONS")) {
                writeNoContent(output, origin);
                return;
            }
            if (!method.equals("GET") && !method.equals("HEAD") && !method.equals("POST")) {
                writeError(output, 405, "Only reading and pushing records is allowed.", origin);
                return;
            }

            route(input, output, method, target, headers, origin);
        } catch (IOException ignored) {
            // A phone that walked out of Wi-Fi mid sync is ordinary.
        } catch (Exception error) {
            // One bad request must never take the worker thread with it.
        } finally {
            closeQuietly(client);
        }
    }

    private static void route(InputStream input, OutputStream output, String method, String target,
            Map<String, String> headers, String origin) throws IOException, JSONException {
        int mark = target.indexOf('?');
        String path = mark < 0 ? target : target.substring(0, mark);
        String query = mark < 0 ? "" : target.substring(mark + 1);
        boolean bodyWanted = method.equals("GET");

        // Reachability probe: answered without a token on purpose. It says
        // only that a NutriTrack phone is here, which the prober already knows.
        if (path.equals("/api/server")) {
            JSONObject payload = new JSONObject()
                    .put("running", true)
                    .put("device", "android")
                    .put("uptimeSeconds", Math.max(0L, (System.currentTimeMillis() - startedAt) / 1000L));
            writeJson(output, 200, payload.toString(), bodyWanted, origin);
            return;
        }

        if (!authorized(headers, query)) {
            writeError(output, 403, "Pairing token required.", origin);
            return;
        }

        Context context = appContext;
        if (context == null) {
            writeError(output, 503, "Server is closing.", origin);
            return;
        }

        switch (path) {
            case "/api/sync": {
                if (method.equals("POST")) {
                    pushRecords(input, output, headers, context, origin);
                    return;
                }
                writeJson(output, 200, exportJson(context), bodyWanted, origin);
                return;
            }
            default:
                writeError(output, 404, "No such address.", origin);
        }
    }

    /**
     * Accepts one device's records and answers with what this phone offers.
     *
     * The body lands as a single line in the inbox and is merged by the web
     * app on this phone, not here. The answer is the export file, which is the
     * phone's state as of its last publish: the caller merges that with its own
     * records, and merging is a join, so a later round closes any gap left by
     * an answer that raced a drain.
     */
    private static void pushRecords(InputStream input, OutputStream output, Map<String, String> headers,
            Context context, String origin) throws IOException, JSONException {
        String body = readBody(input, headers, output, origin);
        if (body == null) return;
        String line = body.replace("\r", "").replace("\n", "").trim();
        if (line.isEmpty() || line.charAt(0) != '{') {
            writeError(output, 400, "Expected a records payload.", origin);
            return;
        }
        NutriTrackFiles.appendLine(context, INCOMING_FILE, line);
        NutriTrackPlugin.notifyLanIncoming();
        writeJson(output, 200, exportJson(context), true, origin);
    }

    /** The export file, or an empty envelope before the first publish. */
    private static String exportJson(Context context) throws IOException {
        String text = NutriTrackFiles.read(context, EXPORT_FILE);
        if (text == null || text.trim().isEmpty()) return "{\"version\":1,\"records\":[]}";
        return text;
    }

    /**
     * The request body, capped so a hostile peer cannot fill the disk. Returns
     * null after an error response has been written.
     */
    private static String readBody(InputStream input, Map<String, String> headers, OutputStream output, String origin)
            throws IOException {
        String raw = headers.get("content-length");
        long length;
        try {
            length = Long.parseLong(raw == null ? "" : raw.trim());
        } catch (NumberFormatException error) {
            writeError(output, 400, "Missing or invalid Content-Length.", origin);
            return null;
        }
        if (length < 0) {
            writeError(output, 400, "Missing or invalid Content-Length.", origin);
            return null;
        }
        if (length > MAX_POST_BYTES) {
            writeError(output, 413, "That payload is too large for this phone.", origin);
            return null;
        }
        byte[] bytes = new byte[(int) length];
        int read = 0;
        while (read < bytes.length) {
            int count = input.read(bytes, read, bytes.length - read);
            if (count < 0) {
                writeError(output, 400, "The payload ended early.", origin);
                return null;
            }
            read += count;
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static boolean authorized(Map<String, String> headers, String query) {
        String expected = token;
        if (expected == null || expected.isEmpty()) return false;
        String presented = headers.get("x-sync-token");
        if (presented == null) presented = queryValue(query, "pair");
        return presented != null && constantTimeEquals(expected, presented);
    }

    /**
     * Compare that does not return early, so a wrong token leaks nothing by
     * timing. The loop runs over the expected token's length whatever was
     * presented: a short value is padded rather than cutting the work short.
     */
    static boolean constantTimeEquals(String left, String right) {
        byte[] a = left.getBytes(StandardCharsets.UTF_8);
        byte[] b = right.getBytes(StandardCharsets.UTF_8);
        int diff = a.length ^ b.length;
        for (int index = 0; index < a.length; index++) {
            diff |= a[index] ^ (index < b.length ? b[index] : 0);
        }
        return diff == 0;
    }

    static String queryValue(String query, String name) {
        if (query == null || query.isEmpty()) return null;
        for (String pair : query.split("&")) {
            int mark = pair.indexOf('=');
            if (mark <= 0) continue;
            if (!pair.substring(0, mark).equals(name)) continue;
            try {
                return URLDecoder.decode(pair.substring(mark + 1), StandardCharsets.UTF_8.name());
            } catch (Exception error) {
                return null;
            }
        }
        return null;
    }

    private static Map<String, String> readHeaders(InputStream input) throws IOException {
        Map<String, String> headers = new HashMap<>();
        for (int count = 0; count <= MAX_HEADERS; count++) {
            String line = readLine(input);
            if (line == null) return headers;
            if (line.isEmpty()) return headers;
            if (count == MAX_HEADERS) return null;
            int mark = line.indexOf(':');
            if (mark <= 0) continue;
            headers.put(line.substring(0, mark).trim().toLowerCase(Locale.ROOT),
                    line.substring(mark + 1).trim());
        }
        return headers;
    }

    /** One CRLF terminated line, capped so a hostile peer cannot grow it without bound. */
    private static String readLine(InputStream input) throws IOException {
        StringBuilder line = new StringBuilder();
        while (line.length() < MAX_REQUEST_LINE) {
            int next = input.read();
            if (next < 0) return line.length() == 0 ? null : line.toString();
            if (next == '\n') {
                int length = line.length();
                if (length > 0 && line.charAt(length - 1) == '\r') line.setLength(length - 1);
                return line.toString();
            }
            line.append((char) next);
        }
        return null;
    }

    /** Allows browser CORS only for local/private origins (desktop app on loopback or LAN). */
    static String trustedOrigin(String origin) {
        if (origin == null || origin.isEmpty()) return null;
        try {
            URI uri = new URI(origin);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) return null;
            if ("capacitor".equalsIgnoreCase(scheme) && "localhost".equalsIgnoreCase(host)) return origin;
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return null;
            return isTrustworthyCleartextHost(host) ? origin : null;
        } catch (Exception error) {
            return null;
        }
    }

    private static void addCorsHeaders(Map<String, String> extra, String origin) {
        if (origin == null) return;
        extra.put("Access-Control-Allow-Origin", origin);
        extra.put("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
        extra.put("Access-Control-Allow-Headers", "Content-Type, x-sync-token");
        extra.put("Vary", "Origin");
    }

    private static void writeNoContent(OutputStream output, String origin) throws IOException {
        Map<String, String> extra = new HashMap<>();
        extra.put("Cache-Control", "no-store");
        addCorsHeaders(extra, origin);
        writeHead(output, 204, "text/plain; charset=utf-8", 0, extra);
        output.flush();
    }

    private static void writeJson(OutputStream output, int status, String body, boolean bodyWanted, String origin)
            throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        Map<String, String> extra = new HashMap<>();
        extra.put("Cache-Control", "no-store");
        addCorsHeaders(extra, origin);
        writeHead(output, status, "application/json; charset=utf-8", bytes.length, extra);
        if (bodyWanted) output.write(bytes);
        output.flush();
    }

    private static void writeError(OutputStream output, int status, String message, String origin) throws IOException {
        String body;
        try {
            body = new JSONObject().put("error", message).toString();
        } catch (JSONException impossible) {
            body = "{}";
        }
        writeJson(output, status, body, true, origin);
    }

    private static void writeHead(OutputStream output, int status, String contentType, long length,
            Map<String, String> extra) throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        head.append("Content-Type: ").append(contentType).append("\r\n");
        head.append("Content-Length: ").append(length).append("\r\n");
        for (Map.Entry<String, String> entry : extra.entrySet()) {
            head.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
        }
        // One request per connection: no keep alive bookkeeping, and a stalled
        // reader cannot hold a worker thread past its own socket timeout.
        head.append("Connection: close\r\n\r\n");
        output.write(head.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 413: return "Payload Too Large";
            case 431: return "Request Header Fields Too Large";
            case 503: return "Service Unavailable";
            default: return "Error";
        }
    }

    private static void closeQuietly(Socket socket) {
        try {
            socket.close();
        } catch (IOException ignored) {
            // Nothing left to do about it.
        }
    }
}