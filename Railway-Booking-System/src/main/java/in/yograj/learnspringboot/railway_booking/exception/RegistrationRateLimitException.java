package in.yograj.learnspringboot.railway_booking.exception;

/**
 * Thrown when registration attempts from a client IP exceed configured rate limits.
 */
public class RegistrationRateLimitException extends RuntimeException {

    private final long retryAfterSeconds;

    public RegistrationRateLimitException(String message, long retryAfterSeconds) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
