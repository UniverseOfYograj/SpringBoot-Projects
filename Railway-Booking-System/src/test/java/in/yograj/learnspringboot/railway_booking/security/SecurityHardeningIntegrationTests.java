package in.yograj.learnspringboot.railway_booking.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import in.yograj.learnspringboot.railway_booking.dto.LoginRequest;
import in.yograj.learnspringboot.railway_booking.dto.TokenRefreshRequest;
import in.yograj.learnspringboot.railway_booking.dto.UserRequestDTO;
import in.yograj.learnspringboot.railway_booking.entity.RefreshToken;
import in.yograj.learnspringboot.railway_booking.entity.User;
import in.yograj.learnspringboot.railway_booking.integration.githubdata.GitHubRailwayDataImportService;
import in.yograj.learnspringboot.railway_booking.integration.railradar.RailRadarClient;
import in.yograj.learnspringboot.railway_booking.repository.RefreshTokenRepository;
import in.yograj.learnspringboot.railway_booking.repository.UserRepository;
import in.yograj.learnspringboot.railway_booking.service.RefreshTokenService;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "DB_URL=jdbc:h2:mem:security-hardening-tests;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.url=jdbc:h2:mem:security-hardening-tests;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "jwt.access-secret=test-access-signing-secret-with-minimum-32-bytes-length",
        "jwt.refresh-secret=test-refresh-signing-secret-with-minimum-32-bytes-length",
        "railway.seat-hold-reaper.enabled=false",
        "railway.cache.enabled=false",
        "tatkal.queue.enabled=false",
        "railway.security.cors.allowed-origins=http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000",
        "railway.security.login.max-attempts-username=3",
        "railway.security.login.max-attempts-ip=5",
        "railway.security.login.block-duration-seconds=60",
        "railway.security.registration.max-attempts-ip=5",
        "railway.security.registration.window-duration-seconds=900",
        "railway.auth.cookie.secure=false",
        "railway.auth.csrf.require-origin=true"
})
class SecurityHardeningIntegrationTests {

    @MockitoBean
    private GitHubRailwayDataImportService gitHubRailwayDataImportService;

    @MockitoBean
    private RailRadarClient railRadarClient;

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private RefreshTokenService refreshTokenService;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private LoginRateLimiter loginRateLimiter;

    @Autowired
    private RegistrationRateLimiter registrationRateLimiter;

    @Autowired
    private MeterRegistry meterRegistry;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    private MockMvc mockMvc;
    private User testUser;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .build();

        loginRateLimiter.resetAll();
        registrationRateLimiter.resetAll();
        refreshTokenRepository.deleteAll();
        userRepository.deleteAll();

        testUser = new User();
        testUser.setUsername("alice");
        testUser.setFullName("Alice Traveler");
        testUser.setEmail("alice@example.com");
        testUser.setPassword(passwordEncoder.encode("ValidPass123!"));
        testUser.setRole("ROLE_USER");
        testUser.setStatus("ACTIVE");
        testUser = userRepository.save(testUser);
    }

    // =========================================================================
    // 1. Invalid Credentials
    // =========================================================================
    @Test
    void login_invalidPassword_returns401Unauthorized() throws Exception {
        LoginRequest req = new LoginRequest("alice", "WrongPassword!");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(jsonPath("$.message").value("Invalid username/email or password"));
    }

    // =========================================================================
    // 2. Repeated Login Attempts and Rate Limits
    // =========================================================================
    @Test
    void login_repeatedFailedAttempts_triggersRateLimit429WithRetryAfter() throws Exception {
        LoginRequest wrongReq = new LoginRequest("alice", "WrongPassword!");

        // First 3 failed attempts (maxAllowed = 3)
        for (int i = 1; i <= 3; i++) {
            mockMvc.perform(post("/api/auth/login")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(wrongReq)))
                    .andExpect(status().isUnauthorized());
        }

        // 4th attempt should be blocked by LoginRateLimiter with HTTP 429
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(wrongReq)))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.status").value(429))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Too many failed login attempts")));
    }

    @Test
    void login_successfulLogin_resetsFailureCounter() throws Exception {
        LoginRequest wrongReq = new LoginRequest("alice", "WrongPassword!");

        // 2 failures (threshold is 3)
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(wrongReq)))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(wrongReq)))
                .andExpect(status().isUnauthorized());

        // Successful login resets counter, emits HttpOnly cookie, and omits refreshToken from JSON
        LoginRequest correctReq = new LoginRequest("alice", "ValidPass123!");
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(correctReq)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andExpect(header().string(HttpHeaders.SET_COOKIE, org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.containsString("railora_refresh_token="),
                        org.hamcrest.Matchers.containsString("Path=/api/auth"),
                        org.hamcrest.Matchers.containsString("HttpOnly"),
                        org.hamcrest.Matchers.containsString("SameSite=Lax"),
                        org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Domain="))
                )));

        // Subsequent failure starts from 1 again (not blocked)
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(wrongReq)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void login_spoofedForwardedFor_usesRemoteAddressForRateLimit() throws Exception {
        String remoteAddress = "198.51.100.10";
        for (int attempt = 1; attempt <= 5; attempt++) {
            assertEquals(401, performLogin(
                    "spoofed-user-" + attempt,
                    "WrongPassword!",
                    remoteAddress,
                    "203.0.113." + attempt));
        }

        assertEquals(429, performLogin("another-user", "WrongPassword!", remoteAddress, null));
    }

    @Test
    void login_successfulLogin_doesNotResetSharedIpFailureCounter() throws Exception {
        String remoteAddress = "198.51.100.11";
        for (int attempt = 1; attempt <= 3; attempt++) {
            assertEquals(401, performLogin(
                    "shared-ip-user-" + attempt,
                    "WrongPassword!",
                    remoteAddress,
                    null));
        }

        assertEquals(200, performLogin("alice", "ValidPass123!", remoteAddress, null));
        assertEquals(401, performLogin("shared-ip-user-4", "WrongPassword!", remoteAddress, null));
        assertEquals(401, performLogin("shared-ip-user-5", "WrongPassword!", remoteAddress, null));
        assertEquals(429, performLogin("shared-ip-user-6", "WrongPassword!", remoteAddress, null));
    }

    @Test
    void login_concurrentFailures_respectUsernameAttemptLimit() throws Exception {
        String body = objectMapper.writeValueAsString(new LoginRequest("alice", "WrongPassword!"));
        List<Integer> statuses = runConcurrently(8, () -> mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andReturn()
                .getResponse()
                .getStatus());

        assertEquals(3, statuses.stream().filter(status -> status == 401).count());
        assertEquals(5, statuses.stream().filter(status -> status == 429).count());
    }

    // =========================================================================
    // 3. Expired Access Token
    // =========================================================================
    @Test
    void expiredAccessToken_isRejectedWith401Unauthorized() throws Exception {
        // Build expired access token (-60 seconds)
        String expiredToken = io.jsonwebtoken.Jwts.builder()
                .subject("alice")
                .claim("role", "ROLE_USER")
                .issuedAt(new java.util.Date(System.currentTimeMillis() - 120_000))
                .expiration(new java.util.Date(System.currentTimeMillis() - 60_000))
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(
                        "test-access-signing-secret-with-minimum-32-bytes-length".getBytes(java.nio.charset.StandardCharsets.UTF_8)))
                .compact();

        mockMvc.perform(get("/api/bookings")
                        .header("Authorization", "Bearer " + expiredToken)
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isUnauthorized());
    }

    // =========================================================================
    // 4. Refresh Token Rotation (RTR) via HttpOnly Cookie & Migration Fallback
    // =========================================================================
    @Test
    void refresh_validCookie_rotatesToken_issuesNewCookieAndRevokesOld() throws Exception {
        RefreshToken initialToken = refreshTokenService.createRefreshToken(testUser);
        String oldTokenStr = initialToken.getToken();

        MvcResult result = mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", oldTokenStr)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andReturn();

        String newTokenStr = extractRefreshCookieValue(result);
        assertNotNull(newTokenStr);
        assertNotEquals(oldTokenStr, newTokenStr);

        // Old token must be marked revoked in DB
        Optional<RefreshToken> oldRecord = refreshTokenRepository.findByToken(oldTokenStr);
        assertTrue(oldRecord.isPresent());
        assertTrue(oldRecord.get().isRevoked(), "Old refresh token must be marked revoked upon rotation");

        // New token must exist and NOT be revoked
        Optional<RefreshToken> newRecord = refreshTokenRepository.findByToken(newTokenStr);
        assertTrue(newRecord.isPresent());
        assertFalse(newRecord.get().isRevoked(), "New refresh token must be active and not revoked");
    }

    @Test
    void refresh_migrationBodyFallback_worksWithoutCookieAndPrefersCookieOverStaleBody() throws Exception {
        RefreshToken initialToken = refreshTokenService.createRefreshToken(testUser);
        String tokenV1 = initialToken.getToken();

        // Step 1: Legacy client without cookie exchanges refreshToken via body once
        MvcResult migrated = mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new TokenRefreshRequest(tokenV1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andReturn();

        String tokenV2 = extractRefreshCookieValue(migrated);
        assertNotNull(tokenV2);
        assertNotEquals(tokenV1, tokenV2);

        // Step 2: Cookie precedence — if cookie T2 and stale/revoked body T1 are both sent,
        // server uses cookie T2 and does NOT trigger false reuse detection on T1
        MvcResult preceded = mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", tokenV2))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new TokenRefreshRequest(tokenV1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andReturn();

        String tokenV3 = extractRefreshCookieValue(preceded);
        assertNotNull(tokenV3);
        assertTrue(refreshTokenRepository.findByToken(tokenV3).isPresent());
    }

    @Test
    void refresh_missingCookieAndBody_returns401AndClearsCookie() throws Exception {
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string(HttpHeaders.SET_COOKIE,
                        org.hamcrest.Matchers.containsString("Max-Age=0")));
    }

    @Test
    void refresh_concurrentRequests_consumeTokenOnlyOnce() throws Exception {
        String token = refreshTokenService.createRefreshToken(testUser).getToken();

        List<Integer> statuses = runConcurrently(2, () -> mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", token)))
                .andReturn()
                .getResponse()
                .getStatus());

        assertEquals(1, statuses.stream().filter(status -> status == 200).count());
        assertEquals(1, statuses.stream().filter(status -> status == 401).count());
        assertTrue(refreshTokenRepository.findAll().isEmpty(),
                "The losing reuse attempt must revoke the token family, including the rotated token");
    }

    // =========================================================================
    // 5. Expired Refresh Token
    // =========================================================================
    @Test
    void refresh_expiredToken_returns401AndDeletesOnlyExpiredToken() throws Exception {
        RefreshToken expiredToken = new RefreshToken();
        expiredToken.setToken(jwtService.generateRefreshToken(testUser.getUsername()));
        expiredToken.setUser(testUser);
        expiredToken.setExpiresAt(Instant.now().minusSeconds(3600)); // expired 1 hour ago
        expiredToken.setRevoked(false);
        refreshTokenRepository.save(expiredToken);

        RefreshToken activeOtherDeviceToken = refreshTokenService.createRefreshToken(testUser);

        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", expiredToken.getToken())))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string(HttpHeaders.SET_COOKIE,
                        org.hamcrest.Matchers.containsString("Max-Age=0")))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("expired or revoked")));

        assertTrue(refreshTokenRepository.findByToken(expiredToken.getToken()).isEmpty());
        assertTrue(refreshTokenRepository.findByToken(activeOtherDeviceToken.getToken()).isPresent(),
                "Natural expiry on one device must not destroy another device's healthy session");
    }

    // =========================================================================
    // 6. Reuse of an Old (Revoked) Refresh Token
    // =========================================================================
    @Test
    void refresh_reusedOldToken_detectsAttack_revokesAllUserTokensAndReturns401() throws Exception {
        RefreshToken initialToken = refreshTokenService.createRefreshToken(testUser);
        String tokenV1 = initialToken.getToken();

        // Step 1: First rotation -> produces tokenV2 cookie, revokes tokenV1
        MvcResult res1 = mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", tokenV1)))
                .andExpect(status().isOk())
                .andReturn();

        String tokenV2 = extractRefreshCookieValue(res1);
        assertNotNull(tokenV2);

        // Step 2: Replay tokenV1 (REUSE ATTACK)
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", tokenV1)))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string(HttpHeaders.SET_COOKIE,
                        org.hamcrest.Matchers.containsString("Max-Age=0")))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("revoked")));

        // Step 3: Verify that reuse detection revoked ALL user tokens (including tokenV2)
        assertEquals(0, refreshTokenRepository.findAll().size(),
                "All refresh tokens for user must be revoked upon detecting a reuse attack");
    }

    // =========================================================================
    // 7. CSRF Validation on Cookie-Consuming Auth Endpoints
    // =========================================================================
    @Test
    void csrfOriginAndSecFetchValidation_blocksCrossSiteAndMissingOrigin() throws Exception {
        RefreshToken token = refreshTokenService.createRefreshToken(testUser);
        String tokenStr = token.getToken();
        String accessToken = jwtService.generateAccessToken(testUser.getUsername(), testUser.getRole());

        // Evil Origin on /refresh, /logout, /logout-all -> 403
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "https://evil.example")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/logout")
                        .header(HttpHeaders.ORIGIN, "https://evil.example")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/logout-all")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                        .header(HttpHeaders.ORIGIN, "https://evil.example")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        // Untrusted Referer on /refresh -> 403
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.REFERER, "https://evil.example/steal")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        // Sec-Fetch-Site: cross-site even with spoofed Origin -> 403
        mockMvc.perform(post("/api/auth/logout")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .header("Sec-Fetch-Site", "cross-site")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        // Missing both Origin and Referer -> 403
        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/logout")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/logout-all")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isForbidden());

        // Valid Referer fallback (without Origin) succeeds
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.REFERER, "http://localhost:5173/dashboard")
                        .cookie(new Cookie("railora_refresh_token", tokenStr)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    // =========================================================================
    // 8. Separated Logout Semantics & 15-Minute Residual Access-Token Window
    // =========================================================================
    @Test
    void logout_revokesOnlyCurrentSession_leavingOtherDeviceActive_andMatchesCookieAttributes() throws Exception {
        String accessTokenA = jwtService.generateAccessToken(testUser.getUsername(), testUser.getRole());
        String deviceAToken = refreshTokenService.createRefreshToken(testUser).getToken();
        String deviceBToken = refreshTokenService.createRefreshToken(testUser).getToken();

        mockMvc.perform(post("/api/auth/logout")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenA)
                        .cookie(new Cookie("railora_refresh_token", deviceAToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Logged out successfully"))
                .andExpect(header().string(HttpHeaders.SET_COOKIE, org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.containsString("railora_refresh_token="),
                        org.hamcrest.Matchers.containsString("Path=/api/auth"),
                        org.hamcrest.Matchers.containsString("Max-Age=0"),
                        org.hamcrest.Matchers.matchesPattern(".*Expires=Thu, 0?1 Jan 1970 00:00:00 GMT.*"),
                        org.hamcrest.Matchers.containsString("HttpOnly"),
                        org.hamcrest.Matchers.containsString("SameSite=Lax"),
                        org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Domain="))
                )));

        // Device A token is marked revoked; Device B token stays active and unrevoked
        Optional<RefreshToken> updatedA = refreshTokenRepository.findByToken(deviceAToken);
        assertTrue(updatedA.isPresent());
        assertTrue(updatedA.get().isRevoked());

        Optional<RefreshToken> deviceBRecord = refreshTokenRepository.findByToken(deviceBToken);
        assertTrue(deviceBRecord.isPresent());
        assertFalse(deviceBRecord.get().isRevoked());

        // Device B refreshes cleanly after Device A signed out normally
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", deviceBToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());

        // Replaying Device A's logged-out token fails with 401
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", deviceAToken)))
                .andExpect(status().isUnauthorized());

        // Accepted 15-minute residual stateless access-token validity window after single-session logout
        mockMvc.perform(get("/api/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("alice"));
    }

    @Test
    void logoutAll_requiresAuth_revokesAllDevices_andAcceptsStatelessAccessTokenResidualWindow() throws Exception {
        // Unauthenticated logout-all must return 401
        mockMvc.perform(post("/api/auth/logout-all")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173"))
                .andExpect(status().isUnauthorized());

        // Device A and Device B log in independently
        MvcResult loginA = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest("alice", "ValidPass123!"))))
                .andExpect(status().isOk())
                .andReturn();
        String accessTokenA = objectMapper.readTree(loginA.getResponse().getContentAsString()).get("accessToken").asText();
        String refreshA = extractRefreshCookieValue(loginA);

        MvcResult loginB = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new LoginRequest("alice", "ValidPass123!"))))
                .andExpect(status().isOk())
                .andReturn();
        String accessTokenB = objectMapper.readTree(loginB.getResponse().getContentAsString()).get("accessToken").asText();
        String refreshB = extractRefreshCookieValue(loginB);

        // Device A executes global logout-all
        mockMvc.perform(post("/api/auth/logout-all")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenA)
                        .cookie(new Cookie("railora_refresh_token", refreshA)))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.SET_COOKIE,
                        org.hamcrest.Matchers.containsString("Max-Age=0")))
                .andExpect(jsonPath("$.message").value("Logged out from all devices successfully"));

        assertTrue(refreshTokenRepository.findAll().isEmpty());

        // Both devices fail refresh immediately
        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", refreshA)))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .cookie(new Cookie("railora_refresh_token", refreshB)))
                .andExpect(status().isUnauthorized());

        // Accepted 15-minute residual stateless JWT validity window:
        // already-issued non-expired access tokens remain accepted until jwt.access-expiration-ms elapses.
        mockMvc.perform(get("/api/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessTokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("alice"));
    }

    // =========================================================================
    // 9. Registration Uniform 409 Conflict, Shared Rate Limit & Metrics
    // =========================================================================
    @Test
    void registration_bothEndpoints_returnUniform409AndEnforceSharedIpRateLimit() throws Exception {
        // Duplicate username and duplicate email on /api/auth/register produce identical 409 message
        UserRequestDTO dupUsername = new UserRequestDTO(
                "alice", "Someone Else", "new-email@example.com", "9999999999", "StrongPass1!");
        UserRequestDTO dupEmail = new UserRequestDTO(
                "brand_new_user", "Someone Else", "alice@example.com", "9999999999", "StrongPass1!");

        MvcResult authDupUser = mockMvc.perform(post("/api/auth/register")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.51");
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dupUsername)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Registration could not be completed with the provided details"))
                .andReturn();

        MvcResult authDupEmail = mockMvc.perform(post("/api/auth/register")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.52");
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dupEmail)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Registration could not be completed with the provided details"))
                .andReturn();

        assertEquals(
                objectMapper.readTree(authDupUser.getResponse().getContentAsString()).get("message").asText(),
                objectMapper.readTree(authDupEmail.getResponse().getContentAsString()).get("message").asText()
        );

        // /api/users/register produces the exact same 409 message for username and email collisions
        mockMvc.perform(post("/api/users/register")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.53");
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dupUsername)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Registration could not be completed with the provided details"));

        mockMvc.perform(post("/api/users/register")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.54");
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dupEmail)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Registration could not be completed with the provided details"));

        // Shared rate limiter across both endpoints + ignores spoofed X-Forwarded-For from untrusted peer
        registrationRateLimiter.resetAll();
        String attackerIp = "198.51.100.77";
        double beforeCreated = getCounter("railora.auth.register.attempt", "endpoint", "auth_register", "outcome", "created");
        double beforeRateLimited = getCounter("railora.auth.register.attempt", "endpoint", "users_register", "outcome", "rate_limited");

        for (int i = 1; i <= 3; i++) {
            UserRequestDTO reqDto = new UserRequestDTO(
                    "reguser_a_" + i, "User " + i, "rega" + i + "@example.com", "9999999999", "StrongPass1!");
            mockMvc.perform(post("/api/auth/register")
                            .with(req -> {
                                req.setRemoteAddr(attackerIp);
                                return req;
                            })
                            .header("X-Forwarded-For", "203.0.113." + i)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(reqDto)))
                    .andExpect(status().isCreated());
        }

        for (int i = 4; i <= 5; i++) {
            UserRequestDTO reqDto = new UserRequestDTO(
                    "reguser_b_" + i, "User " + i, "regb" + i + "@example.com", "9999999999", "StrongPass1!");
            mockMvc.perform(post("/api/users/register")
                            .with(req -> {
                                req.setRemoteAddr(attackerIp);
                                return req;
                            })
                            .header("X-Forwarded-For", "203.0.113." + i)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(reqDto)))
                    .andExpect(status().isOk());
        }

        UserRequestDTO blockedReq = new UserRequestDTO(
                "reguser_blocked", "Blocked User", "blocked@example.com", "9999999999", "StrongPass1!");
        mockMvc.perform(post("/api/users/register")
                        .with(req -> {
                            req.setRemoteAddr(attackerIp);
                            return req;
                        })
                        .header("X-Forwarded-For", "203.0.113.200")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(blockedReq)))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.status").value(429));

        mockMvc.perform(post("/api/auth/register")
                        .with(req -> {
                            req.setRemoteAddr(attackerIp);
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(blockedReq)))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));

        assertEquals(beforeCreated + 3.0,
                getCounter("railora.auth.register.attempt", "endpoint", "auth_register", "outcome", "created"));
        assertEquals(beforeRateLimited + 1.0,
                getCounter("railora.auth.register.attempt", "endpoint", "users_register", "outcome", "rate_limited"));
    }

    // =========================================================================
    // 10. CORS Allowed and Rejected Origins
    // =========================================================================
    @Test
    void cors_allowedOrigin_includesAccessControlAllowOrigin() throws Exception {
        mockMvc.perform(options("/api/trains/search")
                        .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"));
    }

    @Test
    void cors_rejectedOrigin_doesNotIncludeAccessControlAllowOrigin() throws Exception {
        mockMvc.perform(options("/api/trains/search")
                        .header(HttpHeaders.ORIGIN, "http://evil-attacker.com")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET"))
                .andExpect(status().isForbidden());
    }

    // =========================================================================
    // 11. Security Headers (API CSP vs Frontend SPA Document CSP)
    // =========================================================================
    @Test
    void securityHeaders_verifiedOnResponses() throws Exception {
        mockMvc.perform(get("/api/trains/search?from=NDLS&to=BCT")
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"))
                .andExpect(header().string("Content-Security-Policy",
                        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"))
                .andExpect(header().string("Referrer-Policy", "strict-origin-when-cross-origin"));
    }

    // =========================================================================
    // 12. Unauthorized Booking Access
    // =========================================================================
    @Test
    void bookings_unauthenticated_returns401() throws Exception {
        mockMvc.perform(get("/api/bookings")
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isUnauthorized());
    }

    private int performLogin(String username, String password, String remoteAddress, String forwardedFor)
            throws Exception {
        MockHttpServletRequestBuilder request = post("/api/auth/login")
                .with(mockRequest -> {
                    mockRequest.setRemoteAddr(remoteAddress);
                    return mockRequest;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new LoginRequest(username, password)));
        if (forwardedFor != null) {
            request.header("X-Forwarded-For", forwardedFor);
        }
        return mockMvc.perform(request).andReturn().getResponse().getStatus();
    }

    private List<Integer> runConcurrently(int requestCount, Callable<Integer> request) throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(requestCount);
        CountDownLatch startGate = new CountDownLatch(1);
        List<Future<Integer>> results = new ArrayList<>();
        try {
            for (int i = 0; i < requestCount; i++) {
                results.add(executor.submit(() -> {
                    startGate.await();
                    return request.call();
                }));
            }
            startGate.countDown();

            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get(30, TimeUnit.SECONDS));
            }
            return statuses;
        } finally {
            executor.shutdownNow();
        }
    }

    private String extractRefreshCookieValue(MvcResult result) {
        List<String> setCookies = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        for (String header : setCookies) {
            for (String segment : header.split(";")) {
                String trimmed = segment.trim();
                if (trimmed.startsWith("railora_refresh_token=")) {
                    String value = trimmed.substring("railora_refresh_token=".length()).trim();
                    if (!value.isEmpty()) {
                        return value;
                    }
                }
            }
        }
        return null;
    }

    private double getCounter(String name, String... tags) {
        Counter counter = meterRegistry.find(name).tags(tags).counter();
        return counter != null ? counter.count() : 0.0;
    }
}
