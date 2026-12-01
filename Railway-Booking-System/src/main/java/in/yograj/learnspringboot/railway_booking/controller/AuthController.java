package in.yograj.learnspringboot.railway_booking.controller;

import in.yograj.learnspringboot.railway_booking.dto.AuthResponse;
import in.yograj.learnspringboot.railway_booking.dto.LoginRequest;
import in.yograj.learnspringboot.railway_booking.dto.TokenRefreshRequest;
import in.yograj.learnspringboot.railway_booking.dto.UserRequestDTO;
import in.yograj.learnspringboot.railway_booking.dto.UserResponseDTO;
import in.yograj.learnspringboot.railway_booking.entity.User;
import in.yograj.learnspringboot.railway_booking.exception.InvalidRefreshTokenException;
import in.yograj.learnspringboot.railway_booking.observability.RailoraMetrics;
import in.yograj.learnspringboot.railway_booking.repository.UserRepository;
import in.yograj.learnspringboot.railway_booking.security.AuthCookieService;
import in.yograj.learnspringboot.railway_booking.security.AuthOriginValidator;
import in.yograj.learnspringboot.railway_booking.security.ClientIpResolver;
import in.yograj.learnspringboot.railway_booking.security.JwtService;
import in.yograj.learnspringboot.railway_booking.security.LoginRateLimiter;
import in.yograj.learnspringboot.railway_booking.security.RegistrationGuard;
import in.yograj.learnspringboot.railway_booking.security.RegistrationRateLimiter;
import in.yograj.learnspringboot.railway_booking.service.RefreshTokenService;
import in.yograj.learnspringboot.railway_booking.service.UserService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final UserService userService;
    private final UserRepository userRepository;
    private final RefreshTokenService refreshTokenService;
    private final LoginRateLimiter loginRateLimiter;
    private final ClientIpResolver clientIpResolver;
    private final RegistrationGuard registrationGuard;
    private final AuthCookieService authCookieService;
    private final AuthOriginValidator authOriginValidator;
    private final RailoraMetrics railoraMetrics;

    public AuthController(AuthenticationManager authenticationManager,
                          JwtService jwtService,
                          UserService userService,
                          UserRepository userRepository,
                          RefreshTokenService refreshTokenService) {
        this(
                authenticationManager,
                jwtService,
                userService,
                userRepository,
                refreshTokenService,
                new LoginRateLimiter(5, 10, 60),
                new ClientIpResolver(),
                new RegistrationGuard(new ClientIpResolver(), new RegistrationRateLimiter(), null),
                new AuthCookieService(),
                new AuthOriginValidator(),
                null
        );
    }

    @Autowired
    public AuthController(AuthenticationManager authenticationManager,
                          JwtService jwtService,
                          UserService userService,
                          UserRepository userRepository,
                          RefreshTokenService refreshTokenService,
                          LoginRateLimiter loginRateLimiter,
                          ClientIpResolver clientIpResolver,
                          RegistrationGuard registrationGuard,
                          AuthCookieService authCookieService,
                          AuthOriginValidator authOriginValidator,
                          @Autowired(required = false) RailoraMetrics railoraMetrics) {
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.userService = userService;
        this.userRepository = userRepository;
        this.refreshTokenService = refreshTokenService;
        this.loginRateLimiter = loginRateLimiter;
        this.clientIpResolver = clientIpResolver;
        this.registrationGuard = registrationGuard;
        this.authCookieService = authCookieService;
        this.authOriginValidator = authOriginValidator;
        this.railoraMetrics = railoraMetrics;
    }

    @PostMapping("/register")
    public ResponseEntity<UserResponseDTO> register(
            @Valid @RequestBody UserRequestDTO request,
            HttpServletRequest servletRequest) {
        UserResponseDTO response = registrationGuard.execute(
                servletRequest,
                "auth_register",
                () -> userService.registerUser(request));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest servletRequest) {
        return login(request, clientIpResolver.resolve(servletRequest));
    }

    public ResponseEntity<AuthResponse> login(LoginRequest request) {
        return login(request, "127.0.0.1");
    }

    public ResponseEntity<AuthResponse> login(LoginRequest request, String clientIp) {
        String username = request.username() != null ? request.username().trim() : "";

        // Reserve capacity before authentication so concurrent requests count toward the limit.
        loginRateLimiter.checkAllowed(clientIp, username);

        Authentication authentication;
        try {
            authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(request.username(), request.password())
            );
            // Release the reservation and reset this username's failure counter.
            loginRateLimiter.recordSuccess(clientIp, username);
        } catch (AuthenticationException ex) {
            loginRateLimiter.recordFailure(clientIp, username);
            throw ex;
        }

        SecurityContextHolder.getContext().setAuthentication(authentication);

        User user = userRepository.findByUsername(request.username())
                .or(() -> userRepository.findByEmail(request.username()))
                .orElseThrow(() -> new IllegalArgumentException("User not found for login: " + request.username()));

        String role = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(authority -> authority.startsWith("ROLE_"))
                .reduce((first, second) -> {
                    throw new IllegalStateException("Authenticated user must have exactly one role");
                })
                .orElseThrow(() -> new IllegalStateException("Authenticated user role is missing"));
        String accessToken = jwtService.generateAccessToken(user.getUsername(), role);
        String refreshToken = refreshTokenService.createRefreshToken(user).getToken();

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, authCookieService.createRefreshCookie(refreshToken).toString())
                .body(new AuthResponse(
                        accessToken,
                        "Bearer",
                        jwtService.getAccessTokenExpirationMs(),
                        "Authentication successful"
                ));
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @RequestBody(required = false) TokenRefreshRequest request,
            HttpServletRequest servletRequest) {
        authOriginValidator.validate(servletRequest);

        Optional<String> cookieToken = authCookieService.extractRefreshToken(servletRequest);
        // Enforce cookie precedence during migration window: ignore body if HttpOnly cookie is present.
        String tokenToRotate = cookieToken
                .orElseGet(() -> request != null && request.refreshToken() != null && !request.refreshToken().isBlank()
                        ? request.refreshToken().trim()
                        : null);

        if (tokenToRotate == null) {
            if (railoraMetrics != null) {
                railoraMetrics.recordAuthTokenEvent("refresh", "missing_token");
            }
            throw new InvalidRefreshTokenException("Refresh token is required");
        }

        RefreshTokenService.TokenRotationResult result;
        try {
            result = refreshTokenService.rotateRefreshToken(tokenToRotate);
        } catch (InvalidRefreshTokenException ex) {
            if (railoraMetrics != null) {
                railoraMetrics.recordAuthTokenEvent("refresh", "rejected");
            }
            throw ex;
        }

        User user;
        String newRefreshToken;
        if (result != null) {
            user = result.user();
            newRefreshToken = result.newRefreshToken();
        } else {
            // Fallback for unit-test mocks stubbing legacy validateAndGetUser
            user = refreshTokenService.validateAndGetUser(tokenToRotate);
            newRefreshToken = tokenToRotate;
        }

        String accessToken = jwtService.generateAccessToken(user.getUsername(), user.getRole());
        if (railoraMetrics != null) {
            railoraMetrics.recordAuthTokenEvent("refresh", cookieToken.isPresent() ? "cookie_rotated" : "migrated");
        }

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, authCookieService.createRefreshCookie(newRefreshToken).toString())
                .body(new AuthResponse(
                        accessToken,
                        "Bearer",
                        jwtService.getAccessTokenExpirationMs(),
                        "Token refreshed successfully"
                ));
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, String>> logout(
            @RequestBody(required = false) TokenRefreshRequest request,
            HttpServletRequest servletRequest) {
        authOriginValidator.validate(servletRequest);

        Optional<String> cookieToken = authCookieService.extractRefreshToken(servletRequest);
        String tokenToRevoke = cookieToken
                .orElseGet(() -> request != null && request.refreshToken() != null && !request.refreshToken().isBlank()
                        ? request.refreshToken().trim()
                        : null);

        if (tokenToRevoke != null) {
            refreshTokenService.revokeToken(tokenToRevoke);
        }
        // Single-session logout revokes only the active browser refresh token; other devices stay signed in.
        if (railoraMetrics != null) {
            railoraMetrics.recordAuthTokenEvent("logout", "single_session");
        }

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, authCookieService.clearRefreshCookie().toString())
                .body(Map.of("message", "Logged out successfully"));
    }

    @PreAuthorize("isAuthenticated()")
    @PostMapping("/logout-all")
    public ResponseEntity<Map<String, String>> logoutAll(
            Authentication authentication,
            HttpServletRequest servletRequest) {
        if (authOriginValidator.hasOriginContextHeadersOrCookie(servletRequest, authCookieService)) {
            authOriginValidator.validate(servletRequest);
        }

        if (authentication != null && authentication.getName() != null) {
            refreshTokenService.revokeAllForUsername(authentication.getName());
        }
        if (railoraMetrics != null) {
            railoraMetrics.recordAuthTokenEvent("logout_all", "all_sessions");
        }

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, authCookieService.clearRefreshCookie().toString())
                .body(Map.of("message", "Logged out from all devices successfully"));
    }
}
