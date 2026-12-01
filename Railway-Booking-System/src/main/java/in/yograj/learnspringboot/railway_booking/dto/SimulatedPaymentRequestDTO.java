package in.yograj.learnspringboot.railway_booking.dto;

public record SimulatedPaymentRequestDTO(
        String idempotencyKey,
        String reason,
        String paymentMethod
) {
    public SimulatedPaymentRequestDTO(String idempotencyKey, String reason) {
        this(idempotencyKey, reason, null);
    }
}
