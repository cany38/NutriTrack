package com.cany38.nutritrack;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/**
 * The one door out of the WebView.
 *
 * Three jobs live here. {@code request} carries real network traffic on
 * Android's side, which is the only way to reach the paired hub or Gemini
 * without CORS and the place the cleartext policy is enforced. The file calls
 * keep the app's own storage behind one lock, shared with the LAN server.
 * {@code lanServer} turns the sharing socket on and off for the sync panel.
 */
@CapacitorPlugin(name = "NutriTrack")
public class NutriTrackPlugin extends Plugin {

    private static final ExecutorService WORKERS = Executors.newFixedThreadPool(3);

    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 30_000;

    /** Set on load so the LAN server can tell the page a payload arrived. */
    private static volatile Runnable lanIncomingHook;

    @Override
    public void load() {
        lanIncomingHook = () -> notifyListeners("lanIncoming", new JSObject());
    }

    /** Called by the LAN server right after a peer's payload lands in the inbox. */
    static void notifyLanIncoming() {
        Runnable hook = lanIncomingHook;
        if (hook != null) hook.run();
    }

    // ==========================================
    // NETWORK
    // ==========================================

    /**
     * One http(s) request, sent from Android's side.
     *
     * https goes anywhere with certificate validation on. Plain http is only
     * allowed to an address inside a trusted network (loopback, RFC1918 or
     * Tailscale), which is exactly what the paired hub is. Redirects are never
     * followed: the next hop could be anywhere and would not pass the gate.
     */
    @PluginMethod
    public void request(PluginCall call) {
        run(call, () -> {
            String spec = call.getString("url", "");
            String method = call.getString("method", "GET").toUpperCase(Locale.ROOT);
            JSObject headers = call.getObject("headers");
            String body = call.getString("body");
            HttpURLConnection connection = null;
            try {
                URL url = new URL(spec);
                boolean secure = "https".equals(url.getProtocol());
                if (!secure && !"http".equals(url.getProtocol())) {
                    throw new IOException("Only http and https addresses can be reached.");
                }
                if (!secure && !NutriTrackLanServer.isTrustworthyCleartextHost(url.getHost())) {
                    throw new IOException("Plain http is only allowed inside the trusted local network.");
                }
                connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
                connection.setReadTimeout(READ_TIMEOUT_MS);
                connection.setRequestMethod(method);
                if (headers != null) {
                    Iterator<String> names = headers.keys();
                    while (names.hasNext()) {
                        String name = names.next();
                        Object value = headers.get(name);
                        if (value != null) connection.setRequestProperty(name, String.valueOf(value));
                    }
                }
                byte[] payload = body == null ? null : body.getBytes(StandardCharsets.UTF_8);
                if (payload != null && payload.length > 0) {
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(payload.length);
                    try (OutputStream output = connection.getOutputStream()) {
                        output.write(payload);
                    }
                }
                int status = connection.getResponseCode();
                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                JSObject responseHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : connection.getHeaderFields().entrySet()) {
                    if (entry.getKey() == null || entry.getValue() == null || entry.getValue().isEmpty()) continue;
                    responseHeaders.put(entry.getKey(), String.join(", ", entry.getValue()));
                }
                resolve(call, status, stream == null ? "" : readAll(stream), responseHeaders);
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    // ==========================================
    // STORAGE
    // ==========================================

    @PluginMethod
    public void readFile(PluginCall call) {
        run(call, () -> {
            JSObject result = new JSObject();
            result.put("text", orJsonNull(NutriTrackFiles.read(getContext(), call.getString("path", ""))));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void takeFile(PluginCall call) {
        run(call, () -> {
            JSObject result = new JSObject();
            result.put("text", orJsonNull(NutriTrackFiles.take(getContext(), call.getString("path", ""))));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        run(call, () -> {
            NutriTrackFiles.write(getContext(), call.getString("path", ""), call.getString("text", ""));
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void appendLine(PluginCall call) {
        run(call, () -> {
            NutriTrackFiles.appendLine(getContext(), call.getString("path", ""), call.getString("text", ""));
            JSObject result = new JSObject();
            result.put("ok", true);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void listDir(PluginCall call) {
        run(call, () -> {
            String[] names = NutriTrackFiles.list(getContext(), call.getString("path", ""));
            JSArray list = new JSArray();
            for (String name : names) list.put(name);
            JSObject result = new JSObject();
            result.put("names", list);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        run(call, () -> {
            boolean ok = NutriTrackFiles.delete(getContext(), call.getString("path", ""));
            JSObject result = new JSObject();
            result.put("ok", ok);
            call.resolve(result);
        });
    }

    // ==========================================
    // SHARING SERVICE
    // ==========================================

    @PluginMethod
    public void lanStatus(PluginCall call) {
        run(call, () -> call.resolve(JSObject.fromJSONObject(NutriTrackLanServer.status(getContext()))));
    }

    /**
     * Turns sharing on or off.
     *
     * The listener is opened first and the foreground service second, so a
     * port that cannot be bound surfaces as an error on the switch instead of
     * a notification with nothing behind it. Stopping goes the other way: the
     * service is asked to end and its onDestroy closes the socket, which keeps
     * a single owner for the lifetime.
     */
    @PluginMethod
    public void lanServer(PluginCall call) {
        run(call, () -> {
            Boolean wanted = call.getBoolean("enabled");
            if (wanted == null) {
                call.reject("Expected { enabled: true } or { enabled: false }.");
                return;
            }
            if (wanted == NutriTrackLanServer.isRunning()) {
                call.resolve(JSObject.fromJSONObject(NutriTrackLanServer.status(getContext())));
                return;
            }
            if (wanted) {
                try {
                    NutriTrackLanServer.start(getContext());
                } catch (IOException error) {
                    call.reject("Sharing could not be opened: " + truncate(message(error), 200));
                    return;
                }
                NutriTrackLanServerService.start(getContext(), NutriTrackLanServer.lanAddress());
            } else {
                NutriTrackLanServerService.stop(getContext());
                NutriTrackLanServer.stop();
            }
            call.resolve(JSObject.fromJSONObject(NutriTrackLanServer.status(getContext())));
        });
    }

    // ==========================================
    // HELPERS
    // ==========================================

    /** Runs the work off the bridge thread and answers with a clean error either way. */
    private void run(PluginCall call, ThrowingRunnable work) {
        try {
            WORKERS.execute(() -> {
                try {
                    work.run();
                } catch (Exception error) {
                    resolveJson(call, 500, jsonError("Android step failed: " + truncate(message(error), 320)));
                }
            });
        } catch (RejectedExecutionException full) {
            resolveJson(call, 503, jsonError("The app is busy. Try again in a moment."));
        }
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static void resolveJson(PluginCall call, int status, JSONObject body) {
        resolve(call, status, body.toString(), null);
    }

    private static void resolve(PluginCall call, int status, String body, JSObject headers) {
        JSObject response = new JSObject();
        response.put("status", status);
        response.put("body", body);
        JSObject outputHeaders = headers == null ? new JSObject() : headers;
        if (!outputHeaders.has("Content-Type")) outputHeaders.put("Content-Type", "application/json; charset=utf-8");
        response.put("headers", outputHeaders);
        call.resolve(response);
    }

    private static JSONObject jsonError(String message) {
        try {
            return new JSONObject().put("error", message);
        } catch (JSONException impossible) {
            return new JSONObject();
        }
    }

    private static String message(Throwable error) {
        return error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
    }

    private static String truncate(String value, int limit) {
        return value.length() <= limit ? value : value.substring(0, limit);
    }

    /** JSON has no bare null in an object, so a missing text is a JSON null. */
    private static Object orJsonNull(String value) {
        return value == null ? JSONObject.NULL : value;
    }

    private static String readAll(InputStream input) throws IOException {
        try (InputStream stream = input) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream(64 * 1024);
            byte[] chunk = new byte[64 * 1024];
            int count;
            while ((count = stream.read(chunk)) != -1) buffer.write(chunk, 0, count);
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }
}