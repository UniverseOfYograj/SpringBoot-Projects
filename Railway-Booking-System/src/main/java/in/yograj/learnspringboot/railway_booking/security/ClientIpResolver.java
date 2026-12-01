package in.yograj.learnspringboot.railway_booking.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;

/**
 * Resolves the effective client IP address without blindly trusting caller-supplied headers.
 *
 * <p>Uses {@code request.getRemoteAddr()} unless the immediate peer belongs to an explicitly configured
 * trusted proxy CIDR in {@code railway.security.trusted-proxies}. Only then does it walk
 * {@code X-Forwarded-For} from right to left, stopping at the first untrusted hop. Malformed chains
 * or untrusted peers fall back cleanly to the immediate socket peer address.</p>
 */
@Component
public class ClientIpResolver {

    private final List<CidrBlock> trustedProxies;

    public ClientIpResolver() {
        this("");
    }

    public ClientIpResolver(
            @Value("${railway.security.trusted-proxies:}") String trustedProxyCidrs) {
        this.trustedProxies = parseTrustedProxies(trustedProxyCidrs);
    }

    public String resolve(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }

        String remoteAddress = request.getRemoteAddr();
        InetAddress peer = parseIpLiteral(remoteAddress);
        if (peer == null || !isTrustedProxy(peer)) {
            return usableAddress(remoteAddress);
        }

        List<InetAddress> forwardedAddresses = parseForwardedFor(request.getHeaders("X-Forwarded-For"));
        if (forwardedAddresses.isEmpty()) {
            return usableAddress(remoteAddress);
        }

        InetAddress currentHop = peer;
        for (int i = forwardedAddresses.size() - 1; i >= 0 && isTrustedProxy(currentHop); i--) {
            currentHop = forwardedAddresses.get(i);
        }
        return currentHop.getHostAddress();
    }

    private boolean isTrustedProxy(InetAddress address) {
        return trustedProxies.stream().anyMatch(cidr -> cidr.contains(address));
    }

    private static String usableAddress(String address) {
        return address == null || address.isBlank() ? "127.0.0.1" : address.trim();
    }

    private static List<InetAddress> parseForwardedFor(Enumeration<String> headerValues) {
        if (headerValues == null) {
            return List.of();
        }
        List<InetAddress> addresses = new ArrayList<>();
        while (headerValues.hasMoreElements()) {
            String header = headerValues.nextElement();
            if (header == null || header.isBlank()) {
                continue;
            }
            String[] parts = header.split(",", -1);
            for (String part : parts) {
                InetAddress address = parseIpLiteral(part.trim());
                if (address == null) {
                    return List.of();
                }
                addresses.add(address);
            }
        }
        return addresses;
    }

    private static List<CidrBlock> parseTrustedProxies(String configuredCidrs) {
        if (configuredCidrs == null || configuredCidrs.isBlank()) {
            return List.of();
        }

        List<CidrBlock> blocks = new ArrayList<>();
        for (String value : configuredCidrs.split(",")) {
            String cidr = value.trim();
            if (cidr.isEmpty()) {
                continue;
            }
            String[] parts = cidr.split("/", -1);
            InetAddress network = parseIpLiteral(parts[0]);
            if (network == null || parts.length > 2) {
                throw new IllegalArgumentException("Invalid trusted proxy CIDR: " + cidr);
            }
            int prefixLength;
            try {
                prefixLength = parts.length == 1
                        ? network.getAddress().length * Byte.SIZE
                        : Integer.parseInt(parts[1]);
            } catch (NumberFormatException ex) {
                throw new IllegalArgumentException("Invalid trusted proxy CIDR: " + cidr, ex);
            }
            if (prefixLength < 0 || prefixLength > network.getAddress().length * Byte.SIZE) {
                throw new IllegalArgumentException("Invalid trusted proxy CIDR: " + cidr);
            }
            blocks.add(new CidrBlock(network.getAddress(), prefixLength));
        }
        return List.copyOf(blocks);
    }

    private static InetAddress parseIpLiteral(String value) {
        if (value == null || value.isBlank() || value.indexOf('%') >= 0) {
            return null;
        }
        String candidate = value.trim();
        if (candidate.indexOf(':') < 0) {
            String[] octets = candidate.split("\\.", -1);
            if (octets.length != 4) {
                return null;
            }
            for (String octet : octets) {
                if (octet.isEmpty() || !octet.chars().allMatch(Character::isDigit)) {
                    return null;
                }
                try {
                    if (Integer.parseInt(octet) > 255) {
                        return null;
                    }
                } catch (NumberFormatException ex) {
                    return null;
                }
            }
        } else if (!candidate.matches("[0-9a-fA-F:.]+")) {
            return null;
        }

        try {
            InetAddress address = InetAddress.getByName(candidate);
            if (candidate.indexOf(':') >= 0 && !(address instanceof Inet6Address)) {
                return null;
            }
            return address;
        } catch (UnknownHostException ex) {
            return null;
        }
    }

    private record CidrBlock(byte[] networkAddress, int prefixLength) {
        private boolean contains(InetAddress candidate) {
            byte[] candidateAddress = candidate.getAddress();
            if (candidateAddress.length != networkAddress.length) {
                return false;
            }
            int fullBytes = prefixLength / Byte.SIZE;
            int remainingBits = prefixLength % Byte.SIZE;
            for (int i = 0; i < fullBytes; i++) {
                if (candidateAddress[i] != networkAddress[i]) {
                    return false;
                }
            }
            if (remainingBits == 0) {
                return true;
            }
            int mask = 0xFF << (Byte.SIZE - remainingBits);
            return (candidateAddress[fullBytes] & mask) == (networkAddress[fullBytes] & mask);
        }
    }
}
