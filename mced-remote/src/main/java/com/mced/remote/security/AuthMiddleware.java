package com.mced.remote.security;

import com.sun.net.httpserver.HttpExchange;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class AuthMiddleware {
    private static final int MAX_FAILURES = 10;
    private static final long WINDOW_MS = 60_000;
    private static final long LOCKOUT_MS = 5 * 60_000;

    private final byte[] apiKey;
    private final Map<String, long[]> failures = new ConcurrentHashMap<>(); // ip -> {count, windowStart, lockedUntil}

    public AuthMiddleware(String apiKey) {
        this.apiKey = apiKey.getBytes(StandardCharsets.UTF_8);
    }

    /** True while this client is locked out after too many failed attempts. */
    public boolean isLockedOut(HttpExchange exchange) {
        long[] f = failures.get(clientIp(exchange));
        return f != null && f[2] > System.currentTimeMillis();
    }

    public boolean authenticate(HttpExchange exchange) {
        String ip = clientIp(exchange);
        long now = System.currentTimeMillis();
        long[] state = failures.get(ip);
        if (state != null && state[2] > now) return false;

        String key = exchange.getRequestHeaders().getFirst("X-API-Key");
        byte[] given = key == null ? new byte[0] : key.getBytes(StandardCharsets.UTF_8);
        // Constant-time comparison (also hides the key length behind a hash-free isEqual).
        boolean ok = key != null && MessageDigest.isEqual(apiKey, given);

        if (ok) {
            failures.remove(ip);
            return true;
        }
        long[] f = failures.computeIfAbsent(ip, k -> new long[] {0, now, 0});
        synchronized (f) {
            if (now - f[1] > WINDOW_MS) { f[0] = 0; f[1] = now; }
            if (++f[0] >= MAX_FAILURES) { f[2] = now + LOCKOUT_MS; f[0] = 0; }
        }
        return false;
    }

    private static String clientIp(HttpExchange exchange) {
        return exchange.getRemoteAddress().getAddress().getHostAddress();
    }
}
