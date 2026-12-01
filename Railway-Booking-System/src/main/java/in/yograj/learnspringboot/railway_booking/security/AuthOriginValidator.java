package in.yograj.learnspringboot.railway_booking.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Validates Origin, Referer, and Sec-Fetch-Site headers on cookie-consuming auth endpoints
 * (/api/auth/refresh, /api/auth/logout, and cookie-bearing /api/auth/logout-all) to defeat CSRF.
 */
@Component
public class AuthOriginValidator {

    private static final String DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000";

    private final Set<String> allowedOrigins;
    private final boolean requireOriginHeader;

    public AuthOriginValidator() {
        this(DEFAULT_ORIGINS, true);
    }

    @Autowired
    public AuthOriginValidator(
            @Value("${railway.security.cors.allowed-origins:" + DEFAULT_ORIGINS + "}") String allowedOriginsConfig,
            @Value("${railway.auth.csrf.require-origin:true}") boolean requireOriginHeader) {
        this.allowedOrigins = parseAllowedOrigins(allowedOriginsConfig);
        this.requireOriginHeader = requireOriginHeader;
    }

    public void validate(HttpServletRequest request) {
        if (request == null) {
            return;
        }

        String secFetchSite = request.getHeader("Sec-Fetch-Site");
        if (secFetchSite != null && "cross-site".equalsIgnoreCase(secFetchSite.trim())) {
            throw new AccessDeniedException("Cross-site request blocked by CSRF protection");
        }

        String originHeader = request.getHeader("Origin");
        if (originHeader != null && !originHeader.isBlank()) {
            String normalizedOrigin = normalizeOrigin(originHeader);
            if (normalizedOrigin == null || !allowedOrigins.contains(normalizedOrigin)) {
                throw new AccessDeniedException("Request origin is not allowed for authentication state transitions");
            }
            return;
        }

        String refererHeader = request.getHeader("Referer");
        if (refererHeader != null && !refererHeader.isBlank()) {
            String normalizedRefererOrigin = normalizeOrigin(refererHeader);
            if (normalizedRefererOrigin == null || !allowedOrigins.contains(normalizedRefererOrigin)) {
                throw new AccessDeniedException("Request referer origin is not allowed for authentication state transitions");
            }
            return;
        }

        if (requireOriginHeader) {
            throw new AccessDeniedException("Origin or Referer header is required");
        }
    }

    public boolean hasOriginContextHeadersOrCookie(HttpServletRequest request, AuthCookieService cookieService) {
        if (request == null) {
            return false;
        }
        boolean hasOriginHeader = request.getHeader("Origin") != null && !request.getHeader("Origin").isBlank();
        boolean hasRefererHeader = request.getHeader("Referer") != null && !request.getHeader("Referer").isBlank();
        boolean hasSecFetchSite = request.getHeader("Sec-Fetch-Site") != null && !request.getHeader("Sec-Fetch-Site").isBlank();
        boolean hasRefreshCookie = cookieService != null && cookieService.extractRefreshToken(request).isPresent();
        return hasOriginHeader || hasRefererHeader || hasSecFetchSite || hasRefreshCookie;
    }

    private static Set<String> parseAllowedOrigins(String allowedOriginsConfig) {
        if (allowedOriginsConfig == null || allowedOriginsConfig.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(allowedOriginsConfig.split(","))
                .map(AuthOriginValidator::normalizeOrigin)
                .filter(origin -> origin != null && !origin.isBlank())
                .collect(Collectors.toUnmodifiableSet());
    }

    static String normalizeOrigin(String rawUri) {
        if (rawUri == null || rawUri.isBlank() || "null".equalsIgnoreCase(rawUri.trim())) {
            return null;
        }
        try {
            URI uri = new URI(rawUri.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.isBlank()) {
                return null;
            }
            String lowerScheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) {
                return null;
            }
            int port = uri.getPort();
            boolean isDefaultPort = (port == -1)
                    || ("http".equals(lowerScheme) && port == 80)
                    || ("https".equals(lowerScheme) && port == 443);
            String lowerHost = host.toLowerCase(Locale.ROOT);
            return isDefaultPort
                    ? lowerScheme + "://" + lowerHost
                    : lowerScheme + "://" + lowerHost + ":" + port;
        } catch (URISyntaxException ex) {
            return null;
        }
    }
}
