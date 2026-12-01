package in.yograj.learnspringboot.railway_booking.security;

import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseCookie;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AuthCookieAndOriginTests {

    @Test
    void productionCookieIncludesSecureAndMatchingDeletionAttributesWithoutDomain() {
        AuthCookieService service = new AuthCookieService(
                "railora_refresh_token", "/api/auth", true, "Lax", 604_800_000L);

        ResponseCookie created = service.createRefreshCookie("tok-123");
        String createdHeader = created.toString();
        assertTrue(createdHeader.contains("railora_refresh_token=tok-123"));
        assertTrue(createdHeader.contains("Path=/api/auth"));
        assertTrue(createdHeader.contains("Max-Age=604800"));
        assertTrue(createdHeader.contains("HttpOnly"));
        assertTrue(createdHeader.contains("Secure"));
        assertTrue(createdHeader.contains("SameSite=Lax"));
        assertFalse(createdHeader.contains("Domain="));

        ResponseCookie cleared = service.clearRefreshCookie();
        String clearedHeader = cleared.toString();
        assertTrue(clearedHeader.contains("railora_refresh_token="));
        assertTrue(clearedHeader.contains("Path=/api/auth"));
        assertTrue(clearedHeader.contains("Max-Age=0"));
        assertTrue(clearedHeader.contains("Expires=Thu, 01 Jan 1970 00:00:00 GMT"));
        assertTrue(clearedHeader.contains("HttpOnly"));
        assertTrue(clearedHeader.contains("Secure"));
        assertTrue(clearedHeader.contains("SameSite=Lax"));
        assertFalse(clearedHeader.contains("Domain="));
    }

    @Test
    void localDevCookieOmitsSecureFlagWhenDisabled() {
        AuthCookieService service = new AuthCookieService(
                "railora_refresh_token", "/api/auth", false, "Lax", 604_800_000L);

        String createdHeader = service.createRefreshCookie("tok-dev").toString();
        assertTrue(createdHeader.contains("HttpOnly"));
        assertTrue(createdHeader.contains("SameSite=Lax"));
        assertFalse(createdHeader.contains("Secure"));

        String clearedHeader = service.clearRefreshCookie().toString();
        assertTrue(clearedHeader.contains("Path=/api/auth"));
        assertTrue(clearedHeader.contains("Max-Age=0"));
        assertFalse(clearedHeader.contains("Secure"));
    }

    @Test
    void originValidatorAcceptsMatchingOriginOrRefererAndRejectsSpoofsOrMissingHeaders() {
        AuthOriginValidator validator = new AuthOriginValidator(
                "https://railora-frontend.vercel.app,http://localhost:5173", true);

        MockHttpServletRequest validOrigin = new MockHttpServletRequest("POST", "/api/auth/refresh");
        validOrigin.addHeader("Origin", "https://railora-frontend.vercel.app:443");
        validOrigin.addHeader("Sec-Fetch-Site", "same-origin");
        assertDoesNotThrow(() -> validator.validate(validOrigin));

        MockHttpServletRequest validReferer = new MockHttpServletRequest("POST", "/api/auth/logout");
        validReferer.addHeader("Referer", "http://localhost:5173/bookings/123?tab=active");
        assertDoesNotThrow(() -> validator.validate(validReferer));

        MockHttpServletRequest evilOrigin = new MockHttpServletRequest("POST", "/api/auth/refresh");
        evilOrigin.addHeader("Origin", "https://evil.example");
        assertThrows(AccessDeniedException.class, () -> validator.validate(evilOrigin));

        MockHttpServletRequest nullOrigin = new MockHttpServletRequest("POST", "/api/auth/refresh");
        nullOrigin.addHeader("Origin", "null");
        assertThrows(AccessDeniedException.class, () -> validator.validate(nullOrigin));

        MockHttpServletRequest evilReferer = new MockHttpServletRequest("POST", "/api/auth/logout");
        evilReferer.addHeader("Referer", "https://railora-frontend.vercel.app.evil.com/phish");
        assertThrows(AccessDeniedException.class, () -> validator.validate(evilReferer));

        MockHttpServletRequest crossSiteSecFetch = new MockHttpServletRequest("POST", "/api/auth/refresh");
        crossSiteSecFetch.addHeader("Origin", "https://railora-frontend.vercel.app");
        crossSiteSecFetch.addHeader("Sec-Fetch-Site", "cross-site");
        assertThrows(AccessDeniedException.class, () -> validator.validate(crossSiteSecFetch));

        MockHttpServletRequest missingBoth = new MockHttpServletRequest("POST", "/api/auth/refresh");
        assertThrows(AccessDeniedException.class, () -> validator.validate(missingBoth));
    }

    @Test
    void registrationRateLimiterBoundsTrackedIps() {
        RegistrationRateLimiter limiter = new RegistrationRateLimiter(5, 900, 100);
        for (int i = 0; i < 150; i++) {
            limiter.checkAllowed("198.51.100." + (i % 250) + "." + i);
        }
        assertTrue(limiter.trackedKeyCount() <= 100);
        assertEquals(100, limiter.trackedKeyCount());
    }
}
