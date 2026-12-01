package in.yograj.learnspringboot.railway_booking.security;

import in.yograj.learnspringboot.railway_booking.exception.RegistrationRateLimitException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Comparator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bounded in-memory, IP-scoped rate limiter shared across both public registration endpoints
 * ({@code /api/auth/register} and {@code /api/users/register}).
 * Limits total registration velocity per client IP within a fixed window and caps map cardinality
 * to protect heap memory on constrained instances.
 */
@Component
public class RegistrationRateLimiter {

    private static final Logger log = LoggerFactory.getLogger(RegistrationRateLimiter.class);

    private final int maxAttemptsPerIp;
    private final long windowDurationMs;
    private final int maxTrackedIps;
    private final ConcurrentHashMap<String, WindowEntry> windows = new ConcurrentHashMap<>();

    public RegistrationRateLimiter() {
        this(5, 900, 10_000);
    }

    public RegistrationRateLimiter(int maxAttemptsPerIp, long windowDurationSeconds) {
        this(maxAttemptsPerIp, windowDurationSeconds, 10_000);
    }

    @Autowired
    public RegistrationRateLimiter(
            @Value("${railway.security.registration.max-attempts-ip:5}") int maxAttemptsPerIp,
            @Value("${railway.security.registration.window-duration-seconds:900}") long windowDurationSeconds,
            @Value("${railway.security.registration.max-tracked-ips:10000}") int maxTrackedIps) {
        this.maxAttemptsPerIp = Math.max(1, maxAttemptsPerIp);
        this.windowDurationMs = Math.max(1L, windowDurationSeconds) * 1000L;
        this.maxTrackedIps = Math.max(100, maxTrackedIps);
    }

    private static final class WindowEntry {
        int count;
        final long windowStart;

        WindowEntry(long now) {
            this.count = 1;
            this.windowStart = now;
        }
    }

    public synchronized void checkAllowed(String clientIp) {
        long now = System.currentTimeMillis();
        pruneExpired(now);

        String key = normalizeIpKey(clientIp);
        WindowEntry entry = windows.get(key);
        if (entry == null || (now - entry.windowStart) >= windowDurationMs) {
            if (entry == null && windows.size() >= maxTrackedIps) {
                evictOldest();
            }
            windows.put(key, new WindowEntry(now));
            return;
        }

        if (entry.count >= maxAttemptsPerIp) {
            long remainingMs = Math.max(1L, windowDurationMs - (now - entry.windowStart));
            long retryAfterSeconds = Math.max(1L, (remainingMs + 999L) / 1000L);
            log.warn("Registration rate limit exceeded (attempts={}, retryAfterSeconds={})",
                    entry.count, retryAfterSeconds);
            throw new RegistrationRateLimitException(
                    "Too many registration attempts from this network. Please try again after "
                            + retryAfterSeconds + " seconds.",
                    retryAfterSeconds);
        }

        entry.count++;
    }

    public synchronized void resetAll() {
        windows.clear();
    }

    synchronized int trackedKeyCount() {
        return windows.size();
    }

    private void pruneExpired(long now) {
        windows.entrySet().removeIf(entry -> (now - entry.getValue().windowStart) >= windowDurationMs);
    }

    private void evictOldest() {
        windows.entrySet().stream()
                .min(Comparator.comparingLong(e -> e.getValue().windowStart))
                .map(Map.Entry::getKey)
                .ifPresent(windows::remove);
    }

    private static String normalizeIpKey(String clientIp) {
        return (clientIp == null || clientIp.isBlank()) ? "unknown" : clientIp.trim();
    }
}
