package in.yograj.learnspringboot.railway_booking.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ClientIpResolverTests {

    @Test
    void untrustedRemotePeerIgnoresSpoofedForwardedFor() {
        ClientIpResolver resolver = new ClientIpResolver("10.0.0.0/8,172.16.0.0/12");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("198.51.100.25");
        request.addHeader("X-Forwarded-For", "203.0.113.9");

        assertEquals("198.51.100.25", resolver.resolve(request));
    }

    @Test
    void trustedProxyUnwindsRightToLeftAndIgnoresAttackerLeftHop() {
        ClientIpResolver resolver = new ClientIpResolver("10.0.0.0/8,172.16.0.0/12");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.2.3.4");
        // Attacker prepended 1.2.3.4 on client side; trusted edge appended real client 198.51.100.44 and internal hop 172.16.0.10
        request.addHeader("X-Forwarded-For", "1.2.3.4, 198.51.100.44, 172.16.0.10");

        assertEquals("198.51.100.44", resolver.resolve(request));
    }

    @Test
    void multipleForwardedForHeadersHandledCleanly() {
        ClientIpResolver resolver = new ClientIpResolver("10.0.0.0/8");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.0.0.5");
        request.addHeader("X-Forwarded-For", "203.0.113.77");
        request.addHeader("X-Forwarded-For", "10.0.0.99");

        assertEquals("203.0.113.77", resolver.resolve(request));
    }

    @Test
    void ipv6TrustedProxyCidrUnwindsProperly() {
        ClientIpResolver resolver = new ClientIpResolver("2001:db8:1::/48");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("2001:db8:1::42");
        request.addHeader("X-Forwarded-For", "198.51.100.88");

        assertEquals("198.51.100.88", resolver.resolve(request));
    }

    @Test
    void malformedForwardedForFallsBackToRemotePeerAddress() {
        ClientIpResolver resolver = new ClientIpResolver("10.0.0.0/8");
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.0.0.8");
        request.addHeader("X-Forwarded-For", "not-an-ip, 198.51.100.1");

        assertEquals("10.0.0.8", resolver.resolve(request));
    }

    @Test
    void invalidTrustedCidrFailsFastAtConstruction() {
        assertThrows(IllegalArgumentException.class, () -> new ClientIpResolver("10.0.0.1/33"));
        assertThrows(IllegalArgumentException.class, () -> new ClientIpResolver("invalid-cidr"));
    }
}
