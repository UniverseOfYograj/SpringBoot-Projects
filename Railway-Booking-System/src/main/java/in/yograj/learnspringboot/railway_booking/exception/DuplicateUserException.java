package in.yograj.learnspringboot.railway_booking.exception;

/**
 * Thrown when user registration conflicts with an existing account.
 * Intentionally carries a generic message so neither username nor email collisions are disclosed.
 */
public class DuplicateUserException extends RuntimeException {

    public DuplicateUserException(String message) {
        super(message);
    }
}
