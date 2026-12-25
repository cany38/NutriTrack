package com.cany38.nutritrack;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;

/**
 * The app's own storage folder, behind one lock.
 *
 * Two sides write here at once: the WebView through the plugin and the LAN
 * server that accepts a peer's push. The sync inbox in particular is emptied
 * by one side while the other appends to it, so every operation runs under a
 * single lock. That is what makes a read and clear pair atomic and keeps a
 * drain from wiping a payload that arrived while it ran.
 *
 * Every path is relative and stays inside the app's files folder. A name that
 * climbs out with "..", is absolute, or resolves to nothing is refused.
 */
final class NutriTrackFiles {
    private static final Object LOCK = new Object();

    private NutriTrackFiles() {}

    static File resolve(Context context, String path) throws IOException {
        if (path == null) throw new IOException("Missing file name.");
        String normalized = path.replace('\\', '/').trim();
        if (normalized.isEmpty() || normalized.startsWith("/")) {
            throw new IOException("Unsafe file path: " + path);
        }
        File base = context.getApplicationContext().getFilesDir();
        File target = new File(base, normalized);
        String basePath = base.getCanonicalPath();
        String targetPath = target.getCanonicalPath();
        if (!targetPath.startsWith(basePath + File.separator)) {
            throw new IOException("Unsafe file path: " + path);
        }
        return target;
    }

    /** The file as text, or null when it does not exist. */
    static String read(Context context, String path) throws IOException {
        synchronized (LOCK) {
            return readUnlocked(resolve(context, path));
        }
    }

    /**
     * Reads a file and empties it in one step. The sync inbox is drained
     * through this so nothing that lands in it mid drain can be lost.
     */
    static String take(Context context, String path) throws IOException {
        synchronized (LOCK) {
            File file = resolve(context, path);
            String text = readUnlocked(file);
            if (text != null && !file.delete()) {
                // Truncate when the delete fails, so the same payloads can
                // never be read twice.
                new FileOutputStream(file, false).close();
            }
            return text;
        }
    }

    static void write(Context context, String path, String text) throws IOException {
        synchronized (LOCK) {
            File file = resolve(context, path);
            File parent = file.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                throw new IOException("Could not create " + parent.getName() + ".");
            }
            try (FileOutputStream output = new FileOutputStream(file, false)) {
                output.write((text == null ? "" : text).getBytes(StandardCharsets.UTF_8));
            }
        }
    }

    /** Appends one line to a file, keeping it a single line whatever came in. */
    static void appendLine(Context context, String path, String text) throws IOException {
        String line = (text == null ? "" : text).replace("\r", "").replace("\n", "");
        synchronized (LOCK) {
            File file = resolve(context, path);
            File parent = file.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                throw new IOException("Could not create " + parent.getName() + ".");
            }
            try (FileOutputStream output = new FileOutputStream(file, true)) {
                output.write(line.getBytes(StandardCharsets.UTF_8));
                output.write('\n');
            }
        }
    }

    /** File names inside a folder, sorted. An absent folder reads as empty. */
    static String[] list(Context context, String path) throws IOException {
        synchronized (LOCK) {
            File file = resolve(context, path);
            File[] entries = file.isDirectory() ? file.listFiles() : null;
            if (entries == null) return new String[0];
            String[] names = new String[entries.length];
            for (int index = 0; index < entries.length; index++) {
                names[index] = entries[index].getName();
            }
            Arrays.sort(names, Comparator.naturalOrder());
            return names;
        }
    }

    static boolean delete(Context context, String path) throws IOException {
        synchronized (LOCK) {
            File file = resolve(context, path);
            return !file.exists() || file.delete();
        }
    }

    private static String readUnlocked(File file) throws IOException {
        if (!file.isFile()) return null;
        try (FileInputStream input = new FileInputStream(file)) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream(64 * 1024);
            byte[] chunk = new byte[64 * 1024];
            int count;
            while ((count = input.read(chunk)) != -1) buffer.write(chunk, 0, count);
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }
}