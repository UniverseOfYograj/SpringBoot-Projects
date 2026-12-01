package in.yograj.learnspringboot.railway_booking.security;

import in.yograj.learnspringboot.railway_booking.exception.PnrRateLimitException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PnrRateLimiterTests {

    @Test
    void enforcesLimitPerResolvedClientIp() {
        PnrRateLimiter limiter = new PnrRateLimiter(1, 60);
        limiter.checkAllowed("198.51.100.42");

        PnrRateLimitException exception = assertThrows(
                PnrRateLimitException.class,
                () -> limiter.checkAllowed("198.51.100.42"));

        assertTrue(exception.getRetryAfterSeconds() > 0);
    }

    @Test
    void boundsTrackedIpsByEvictingOldestEntriesWhileKeepingRecentLimitsActive() {
        AtomicLong nowMs = new AtomicLong(1_000L);
        PnrRateLimiter limiter = new PnrRateLimiter(1, 60, 3, nowMs::get);

        limiter.checkAllowed("203.0.113.1");
        nowMs.addAndGet(10);
        limiter.checkAllowed("203.0.113.2");
        nowMs.addAndGet(10);
        limiter.checkAllowed("203.0.113.3");
        assertEquals(3, limiter.trackedKeyCount());

        // Adding a 4th IP within window evicts oldest entry (.1) while keeping .2 and .3 limited
        nowMs.addAndGet(10);
        limiter.checkAllowed("203.0.113.4");
        assertEquals(3, limiter.trackedKeyCount());

        assertThrows(PnrRateLimitException.class, () -> limiter.checkAllowed("203.0.113.2"));
        assertThrows(PnrRateLimitException.class, () -> limiter.checkAllowed("203.0.113.3"));
        assertThrows(PnrRateLimitException.class, () -> limiter.checkAllowed("203.0.113.4"));
    }

    @Test
    void prunesExpiredEntriesBeforeCapacityEviction() {
        AtomicLong nowMs = new AtomicLong(10_000L);
        PnrRateLimiter limiter = new PnrRateLimiter(1, 60, 2, nowMs::get);

        limiter.checkAllowed("198.51.100.1");
        nowMs.addAndGet(30_000L);
        limiter.checkAllowed("198.51.100.2");
        assertEquals(2, limiter.trackedKeyCount());

        // Advance past window for .1 (60s+) while .2 stays active (31s elapsed)
        nowMs.addAndGet(35_000L);
        limiter.checkAllowed("198.51.100.3");

        // .1 was pruned due to expiry, .2 remained active and limited alongside .3
        assertEquals(2, limiter.trackedKeyCount());
        assertThrows(PnrRateLimitException.class, () -> limiter.checkAllowed("198.51.100.2"));
        assertThrows(PnrRateLimitException.class, () -> limiter.checkAllowed("198.51.100.3"));
    }

    @Test
    void concurrentChecksRespectRateLimitAndBoundedCapacity() throws Exception {
        AtomicLong nowMs = new AtomicLong(50_000L);
        PnrRateLimiter limiter = new PnrRateLimiter(5, 60, 10, nowMs::get);

        int threads = 20;
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger allowedSameIp = new AtomicInteger();
        AtomicInteger blockedSameIp = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Future<?>> futures = new ArrayList<>();

        try {
            for (int i = 0; i < threads; i++) {
                final int idx = i;
                futures.add(pool.submit(() -> {
                    start.await();
                    try {
                        limiter.checkAllowed("203.0.113.50");
                        allowedSameIp.incrementAndGet();
                    } catch (PnrRateLimitException ex) {
                        blockedSameIp.incrementAndGet();
                    }
                    limiter.checkAllowed("203.0.113." + (100 + idx));
                    return null;
                }));
            }

            start.countDown();
            for (Future<?> future : futures) {
                future.get(10, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }

        assertEquals(5, allowedSameIp.get());
        assertEquals(15, blockedSameIp.get());
        assertTrue(limiter.trackedKeyCount() <= 10);
    }
}
