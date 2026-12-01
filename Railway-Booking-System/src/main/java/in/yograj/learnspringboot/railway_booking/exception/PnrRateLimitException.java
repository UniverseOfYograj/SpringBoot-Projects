package in.yograj.learnspringboot.railway_booking.exception;

public class PnrRateLimitException extends RuntimeException {

    private final long retryAfterSeconds;

    public PnrRateLimitException(String message, long retryAfterSeconds) {
        super(message);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
