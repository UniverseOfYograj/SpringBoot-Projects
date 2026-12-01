package in.yograj.learnspringboot.railway_booking.security;

import in.yograj.learnspringboot.railway_booking.exception.PnrRateLimitException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Comparator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * Bounded in-memory, IP-scoped rate limiter for public PNR status lookups to prevent
 * brute-force 10-digit enumeration attacks while capping tracked IP cardinality.
 */
@Component
public class PnrRateLimiter {

    private static final Logger log = LoggerFactory.getLogger(PnrRateLimiter.class);

    private final int maxRequestsPerWindow;
    private final long windowDurationMs;
    private final int maxTrackedIps;
    private final LongSupplier nowMillisSupplier;
    private final ConcurrentHashMap<String, RequestCounter> counters = new ConcurrentHashMap<>();
    private long sequence;

    public PnrRateLimiter(int maxRequestsPerWindow, long windowDurationSeconds) {
        this(maxRequestsPerWindow, windowDurationSeconds, 10_000, System::currentTimeMillis);
    }

    @Autowired
    public PnrRateLimiter(
            @Value("${railway.security.pnr.max-requests-per-window:30}") int maxRequestsPerWindow,
            @Value("${railway.security.pnr.window-duration-seconds:60}") long windowDurationSeconds,
            @Value("${railway.security.pnr.max-tracked-ips:10000}") int maxTrackedIps) {
        this(maxRequestsPerWindow, windowDurationSeconds, maxTrackedIps, System::currentTimeMillis);
    }

    PnrRateLimiter(
            int maxRequestsPerWindow,
            long windowDurationSeconds,
            int maxTrackedIps,
            LongSupplier nowMillisSupplier) {
        if (maxRequestsPerWindow < 1 || windowDurationSeconds < 1 || maxTrackedIps < 1) {
            throw new IllegalArgumentException("PNR rate-limit values must be positive");
        }
        this.maxRequestsPerWindow = maxRequestsPerWindow;
        this.windowDurationMs = windowDurationSeconds * 1000L;
        this.maxTrackedIps = maxTrackedIps;
        this.nowMillisSupplier = nowMillisSupplier != null ? nowMillisSupplier : System::currentTimeMillis;
    }

    private static final class RequestCounter {
        int count;
        final long windowStart;
        long lastAccessedSequence;

        RequestCounter(long now, long sequence) {
            this.count = 1;
            this.windowStart = now;
            this.lastAccessedSequence = sequence;
        }
    }

    public synchronized void checkAllowed(String clientIp) {
        long now = nowMillisSupplier.getAsLong();
        prune(now);

        String key = clientIp != null && !clientIp.isBlank() ? clientIp.trim() : "unknown";
        RequestCounter counter = counters.get(key);

        if (counter == null || (now - counter.windowStart) > windowDurationMs) {
            if (counter == null && counters.size() >= maxTrackedIps) {
                evictOldest();
            }
            counters.put(key, new RequestCounter(now, ++sequence));
            return;
        }

        counter.lastAccessedSequence = ++sequence;
        if (counter.count >= maxRequestsPerWindow) {
            long remainingSeconds = Math.max(1, (windowDurationMs - (now - counter.windowStart) + 999) / 1000);
            log.warn("PNR lookup rate limit exceeded: {} requests in window. Blocked for {}s",
                    counter.count, remainingSeconds);
            throw new PnrRateLimitException("Too many PNR enquiries from your network. Please retry in "
                    + remainingSeconds + " seconds.", remainingSeconds);
        }

        counter.count++;
    }

    public synchronized void resetAll() {
        counters.clear();
    }

    synchronized int trackedKeyCount() {
        return counters.size();
    }

    private void prune(long now) {
        counters.entrySet().removeIf(entry -> (now - entry.getValue().windowStart) > windowDurationMs);
    }

    private void evictOldest() {
        // Evict non-rate-limited, least-recently-seen IPs before any actively blocked IP
        // so distributed one-shot floods cannot reset an offender's rate-limit block.
        counters.entrySet().stream()
                .min(Comparator.comparingInt((Map.Entry<String, RequestCounter> e) ->
                                e.getValue().count >= maxRequestsPerWindow ? 1 : 0)
                        .thenComparingLong(e -> e.getValue().lastAccessedSequence))
                .map(Map.Entry::getKey)
                .ifPresent(counters::remove);
    }
}
