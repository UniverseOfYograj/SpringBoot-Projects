package in.yograj.learnspringboot.railway_booking.service;

import in.yograj.learnspringboot.railway_booking.entity.RefreshToken;
import in.yograj.learnspringboot.railway_booking.entity.User;
import in.yograj.learnspringboot.railway_booking.exception.InvalidRefreshTokenException;
import in.yograj.learnspringboot.railway_booking.repository.RefreshTokenRepository;
import in.yograj.learnspringboot.railway_booking.repository.UserRepository;
import in.yograj.learnspringboot.railway_booking.security.JwtService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.UUID;

@Service
public class RefreshTokenService {

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenService.class);

    public record TokenRotationResult(User user, String newRefreshToken) {}

    private final RefreshTokenRepository refreshTokenRepository;
    private final JwtService jwtService;
    private final UserRepository userRepository;

    public RefreshTokenService(RefreshTokenRepository refreshTokenRepository, JwtService jwtService) {
        this(refreshTokenRepository, jwtService, null);
    }

    @Autowired
    public RefreshTokenService(RefreshTokenRepository refreshTokenRepository,
                               JwtService jwtService,
                               UserRepository userRepository) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.jwtService = jwtService;
        this.userRepository = userRepository;
    }

    public RefreshToken createRefreshToken(User user) {
        String tokenValue = jwtService.generateRefreshToken(user.getUsername());
        RefreshToken refreshToken = new RefreshToken();
        refreshToken.setToken(tokenValue);
        refreshToken.setUser(user);
        refreshToken.setExpiresAt(Instant.now().plusMillis(jwtService.getRefreshTokenExpirationMs()));
        refreshToken.setRevoked(false);
        return refreshTokenRepository.save(refreshToken);
    }

    /**
     * Rotates a refresh token:
     * 1. Locks and validates the presented token.
     * 2. If already revoked, detects token reuse, revokes all tokens for the user family, and aborts.
     * 3. If naturally expired (and not revoked), deletes only the expired token without terminating other devices.
     * 4. Marks the old token as revoked to detect future reuse attempts.
     * 5. Issues and saves a fresh, single-use refresh token.
     */
    @Transactional(noRollbackFor = {InvalidRefreshTokenException.class, IllegalArgumentException.class})
    public TokenRotationResult rotateRefreshToken(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) {
            throw new InvalidRefreshTokenException("Refresh token is required");
        }

        RefreshToken refreshToken = refreshTokenRepository.findByTokenForUpdate(tokenValue)
                .orElseThrow(() -> new InvalidRefreshTokenException("Invalid refresh token"));

        if (refreshToken.isRevoked()) {
            log.warn("Refresh token reuse detected for userId={}; revoking all active refresh tokens",
                    refreshToken.getUser() != null ? refreshToken.getUser().getUserId() : null);
            revokeAllForUser(refreshToken.getUser());
            throw new InvalidRefreshTokenException("Refresh token revoked; please sign in again");
        }

        if (refreshToken.getExpiresAt().isBefore(Instant.now())) {
            refreshTokenRepository.delete(refreshToken);
            throw new InvalidRefreshTokenException("Refresh token expired or revoked");
        }

        refreshToken.setRevoked(true);
        refreshTokenRepository.save(refreshToken);

        RefreshToken newRefreshToken = createRefreshToken(refreshToken.getUser());
        return new TokenRotationResult(refreshToken.getUser(), newRefreshToken.getToken());
    }

    @Transactional(noRollbackFor = {InvalidRefreshTokenException.class, IllegalArgumentException.class})
    public User validateAndGetUser(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) {
            throw new InvalidRefreshTokenException("Refresh token is required");
        }

        RefreshToken refreshToken = refreshTokenRepository.findByToken(tokenValue)
                .orElseThrow(() -> new InvalidRefreshTokenException("Invalid refresh token"));

        if (refreshToken.isRevoked()) {
            revokeAllForUser(refreshToken.getUser());
            throw new InvalidRefreshTokenException("Refresh token revoked; please sign in again");
        }

        if (refreshToken.getExpiresAt().isBefore(Instant.now())) {
            refreshTokenRepository.delete(refreshToken);
            throw new InvalidRefreshTokenException("Refresh token expired or revoked");
        }

        return refreshToken.getUser();
    }

    @Transactional
    public void revokeToken(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) {
            return;
        }
        refreshTokenRepository.findByToken(tokenValue).ifPresent(token -> {
            token.setRevoked(true);
            refreshTokenRepository.save(token);
        });
    }

    @Transactional
    public void revokeAllForUsername(String username) {
        if (username == null || username.isBlank() || userRepository == null) {
            return;
        }
        userRepository.findByUsername(username).ifPresent(this::revokeAllForUser);
    }

    @Transactional
    public void revokeAllForUser(User user) {
        refreshTokenRepository.deleteByUser(user);
    }

    public String generateUniqueToken() {
        return UUID.randomUUID().toString();
    }
}
