package com.krikbuzz.config;

import org.springframework.stereotype.Component;

@Component
public class AppProperties {
    public final int port;
    public final String databaseUrl;
    public final String jwtSecret;
    public final long jwtExpirationMs;
    public final boolean simEnabled;
    public final long simIntervalMs;
    public final int matchOvers;
    public final String redisUrl;
    public final String groqApiKey;
    public final String groqModel;
    public final long aiTimeoutMs;
    public final String vapidPublicKey;
    public final String vapidPrivateKey;
    public final String vapidSubject;
    public final String adminEmail;
    public final String adminPassword;
    public final String adminName;

    public AppProperties() {
        this.port = Integer.parseInt(DotEnvLoader.get("PORT", "3000"));
        this.databaseUrl = DotEnvLoader.get("DATABASE_URL", "");
        this.jwtSecret = DotEnvLoader.get("JWT_SECRET", "");
        this.jwtExpirationMs = parseDurationMs(DotEnvLoader.get("JWT_EXPIRES_IN", "7d"));
        this.simEnabled = parseBool(DotEnvLoader.get("SIM_ENABLED", "true"));
        long rawInterval = Long.parseLong(DotEnvLoader.get("SIM_INTERVAL_MS", "2500"));
        // Enforce <= 3000ms rule
        this.simIntervalMs = Math.max(50, Math.min(3000, rawInterval));
        this.matchOvers = Math.max(1, Integer.parseInt(DotEnvLoader.get("MATCH_OVERS", "5")));
        this.redisUrl = DotEnvLoader.get("REDIS_URL", "");
        this.groqApiKey = DotEnvLoader.get("GROQ_API_KEY", "");
        this.groqModel = DotEnvLoader.get("GROQ_MODEL", "qwen/qwen3.8-27b");
        this.aiTimeoutMs = Long.parseLong(DotEnvLoader.get("AI_TIMEOUT_MS", "3000"));
        this.vapidPublicKey = DotEnvLoader.get("VAPID_PUBLIC_KEY", "");
        this.vapidPrivateKey = DotEnvLoader.get("VAPID_PRIVATE_KEY", "");
        this.vapidSubject = DotEnvLoader.get("VAPID_SUBJECT", "mailto:admin@krikbuzz.local");
        this.adminEmail = DotEnvLoader.get("ADMIN_EMAIL", "").trim().toLowerCase();
        this.adminPassword = DotEnvLoader.get("ADMIN_PASSWORD", "");
        this.adminName = DotEnvLoader.get("ADMIN_NAME", "Match Admin").trim();
    }

    private static boolean parseBool(String value) {
        return "true".equalsIgnoreCase(value) || "1".equals(value);
    }

    private static long parseDurationMs(String value) {
        if (value == null || value.isBlank()) return 7L * 24 * 3600 * 1000;
        String v = value.trim().toLowerCase();
        try {
            if (v.endsWith("d")) return Long.parseLong(v.substring(0, v.length() - 1)) * 86_400_000L;
            if (v.endsWith("h")) return Long.parseLong(v.substring(0, v.length() - 1)) * 3_600_000L;
            if (v.endsWith("m")) return Long.parseLong(v.substring(0, v.length() - 1)) * 60_000L;
            if (v.endsWith("s")) return Long.parseLong(v.substring(0, v.length() - 1)) * 1_000L;
            return Long.parseLong(v) * 1000L;
        } catch (NumberFormatException ignored) {
            return 7L * 24 * 3600 * 1000;
        }
    }
}
