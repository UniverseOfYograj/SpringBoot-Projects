package in.yograj.learnspringboot.railway_booking.exception;

/**
 * Thrown when a refresh token is missing, malformed, expired, or revoked (including reuse detection).
 * Mapped to HTTP 401 Unauthorized so browser clients can clear invalid sessions cleanly.
 */
public class InvalidRefreshTokenException extends RuntimeException {

    public InvalidRefreshTokenException(String message) {
        super(message);
    }
}
