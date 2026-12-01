package in.yograj.learnspringboot.railway_booking.security;

import in.yograj.learnspringboot.railway_booking.dto.UserResponseDTO;
import in.yograj.learnspringboot.railway_booking.exception.DuplicateUserException;
import in.yograj.learnspringboot.railway_booking.exception.RegistrationRateLimitException;
import in.yograj.learnspringboot.railway_booking.observability.RailoraMetrics;
import in.yograj.learnspringboot.railway_booking.service.UserServiceImpl;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.function.Supplier;

/**
 * Shared guard invoked by both public registration controllers ({@code /api/auth/register} and
 * {@code /api/users/register}) so trusted-proxy IP resolution, rate limiting, uniform conflict handling,
 * and registration telemetry behave identically across both routes.
 */
@Component
public class RegistrationGuard {

    private static final Logger log = LoggerFactory.getLogger(RegistrationGuard.class);

    private final ClientIpResolver clientIpResolver;
    private final RegistrationRateLimiter registrationRateLimiter;
    private final RailoraMetrics railoraMetrics;

    @Autowired
    public RegistrationGuard(
            ClientIpResolver clientIpResolver,
            RegistrationRateLimiter registrationRateLimiter,
            @Autowired(required = false) RailoraMetrics railoraMetrics) {
        this.clientIpResolver = clientIpResolver;
        this.registrationRateLimiter = registrationRateLimiter;
        this.railoraMetrics = railoraMetrics;
    }

    public UserResponseDTO execute(HttpServletRequest request, String endpointTag, Supplier<UserResponseDTO> action) {
        String clientIp = clientIpResolver.resolve(request);
        String maskedIpHash = hashIpForAudit(clientIp);

        try {
            registrationRateLimiter.checkAllowed(clientIp);
        } catch (RegistrationRateLimitException ex) {
            if (railoraMetrics != null) {
                railoraMetrics.recordRegistrationAttempt(endpointTag, "rate_limited");
            }
            log.warn("Registration blocked by rate limiter on endpoint={} ipHash={} retryAfter={}s",
                    endpointTag, maskedIpHash, ex.getRetryAfterSeconds());
            throw ex;
        }

        try {
            UserResponseDTO created = action.get();
            if (railoraMetrics != null) {
                railoraMetrics.recordRegistrationAttempt(endpointTag, "created");
            }
            return created;
        } catch (DuplicateUserException ex) {
            if (railoraMetrics != null) {
                railoraMetrics.recordRegistrationAttempt(endpointTag, "conflict");
            }
            log.warn("Registration conflict on endpoint={} ipHash={}", endpointTag, maskedIpHash);
            throw ex;
        } catch (DataIntegrityViolationException ex) {
            if (railoraMetrics != null) {
                railoraMetrics.recordRegistrationAttempt(endpointTag, "conflict");
            }
            log.warn("Registration DB unique constraint conflict on endpoint={} ipHash={}", endpointTag, maskedIpHash);
            throw new DuplicateUserException(UserServiceImpl.UNIFORM_DUPLICATE_MESSAGE);
        }
    }

    private static String hashIpForAudit(String clientIp) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((clientIp != null ? clientIp : "unknown").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 6);
        } catch (NoSuchAlgorithmException ex) {
            return "hash_unavailable";
        }
    }
}
