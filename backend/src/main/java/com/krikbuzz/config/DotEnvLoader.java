package com.krikbuzz.config;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * Simple zero-dependency loader for .env.local / .env (or ENV_FILE when running tests).
 * Existing OS environment variables always take precedence (e.g., on Render).
 */
public final class DotEnvLoader {
    private DotEnvLoader() {}

    public static void load() {
        String explicit = System.getenv("ENV_FILE");
        if (explicit != null && !explicit.isBlank()) {
            loadFile(resolveRoot().resolve(explicit));
            return;
        }
        Path root = resolveRoot();
        loadFile(root.resolve(".env.local"));
        loadFile(root.resolve(".env"));
    }

    private static Path resolveRoot() {
        Path cwd = Path.of("").toAbsolutePath();
        if (Files.exists(cwd.resolve("render.yaml"))) return cwd;
        Path parent = cwd.getParent();
        if (parent != null && Files.exists(parent.resolve("render.yaml"))) return parent;
        return cwd;
    }

    private static void loadFile(Path file) {
        if (!Files.exists(file)) return;
        try {
            List<String> lines = Files.readAllLines(file);
            for (String raw : lines) {
                String line = raw.trim();
                if (line.isEmpty() || line.startsWith("#")) continue;
                int eq = line.indexOf('=');
                if (eq <= 0) continue;
                String key = line.substring(0, eq).trim();
                String val = line.substring(eq + 1).trim();
                if ((val.startsWith("\"") && val.endsWith("\"")) || (val.startsWith("'") && val.endsWith("'"))) {
                    val = val.substring(1, val.length() - 1);
                }
                if (System.getenv(key) == null && System.getProperty(key) == null) {
                    System.setProperty(key, val);
                }
            }
        } catch (IOException ignored) {
            // Skip unreadable env files
        }
    }

    public static String get(String key, String defaultValue) {
        String env = System.getenv(key);
        if (env != null && !env.isBlank()) return env;
        String prop = System.getProperty(key);
        if (prop != null && !prop.isBlank()) return prop;
        return defaultValue;
    }
}
