package in.yograj.learnspringboot.railway_booking.dto;

/**
 * Optional request body accepted only during the migration window when the HttpOnly refresh cookie
 * is not yet present on the client browser.
 */
public record TokenRefreshRequest(
        String refreshToken
) {}

