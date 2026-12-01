package in.yograj.learnspringboot.railway_booking.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Optional;

/**
 * Centralizes host-only HttpOnly refresh cookie creation, extraction, and deletion.
 * Creation and clearing intentionally share identical Path, SameSite, HttpOnly, Secure, and host-only scope
 * so browsers reliably remove the cookie on logout or session invalidation.
 */
@Service
public class AuthCookieService {

    public static final String DEFAULT_COOKIE_NAME = "railora_refresh_token";
    public static final String DEFAULT_COOKIE_PATH = "/api/auth";
    public static final String DEFAULT_SAME_SITE = "Lax";
    private static final long DEFAULT_REFRESH_EXPIRATION_MS = 604_800_000L;

    private final String cookieName;
    private final String cookiePath;
    private final boolean cookieSecure;
    private final String sameSite;
    private final long refreshExpirationMs;

    public AuthCookieService() {
        this(DEFAULT_COOKIE_NAME, DEFAULT_COOKIE_PATH, false, DEFAULT_SAME_SITE, DEFAULT_REFRESH_EXPIRATION_MS);
    }

    @Autowired
    public AuthCookieService(
            @Value("${railway.auth.cookie.name:" + DEFAULT_COOKIE_NAME + "}") String cookieName,
            @Value("${railway.auth.cookie.path:" + DEFAULT_COOKIE_PATH + "}") String cookiePath,
            @Value("${railway.auth.cookie.secure:false}") boolean cookieSecure,
            @Value("${railway.auth.cookie.same-site:" + DEFAULT_SAME_SITE + "}") String sameSite,
            @Value("${jwt.refresh-expiration-ms:" + DEFAULT_REFRESH_EXPIRATION_MS + "}") long refreshExpirationMs) {
        this.cookieName = (cookieName == null || cookieName.isBlank()) ? DEFAULT_COOKIE_NAME : cookieName.trim();
        this.cookiePath = (cookiePath == null || cookiePath.isBlank()) ? DEFAULT_COOKIE_PATH : cookiePath.trim();
        this.cookieSecure = cookieSecure;
        this.sameSite = (sameSite == null || sameSite.isBlank()) ? DEFAULT_SAME_SITE : sameSite.trim();
        this.refreshExpirationMs = refreshExpirationMs > 0 ? refreshExpirationMs : DEFAULT_REFRESH_EXPIRATION_MS;
    }

    public ResponseCookie createRefreshCookie(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) {
            throw new IllegalArgumentException("Refresh token value must not be blank");
        }
        return baseCookieBuilder(tokenValue)
                .maxAge(Duration.ofMillis(refreshExpirationMs))
                .build();
    }

    public ResponseCookie clearRefreshCookie() {
        return baseCookieBuilder("")
                .maxAge(Duration.ZERO)
                .build();
    }

    public Optional<String> extractRefreshToken(HttpServletRequest request) {
        if (request == null || request.getCookies() == null) {
            return Optional.empty();
        }
        for (Cookie cookie : request.getCookies()) {
            if (cookieName.equals(cookie.getName())) {
                String value = cookie.getValue();
                if (value != null && !value.isBlank()) {
                    return Optional.of(value.trim());
                }
            }
        }
        return Optional.empty();
    }

    public String getCookieName() {
        return cookieName;
    }

    private ResponseCookie.ResponseCookieBuilder baseCookieBuilder(String value) {
        // Domain is deliberately omitted so the browser treats the cookie as strictly host-only.
        return ResponseCookie.from(cookieName, value)
                .httpOnly(true)
                .secure(cookieSecure)
                .path(cookiePath)
                .sameSite(sameSite);
    }
}
