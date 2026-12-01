# Railora Backend API Contract — Phase 1

This note documents the Phase 1 public PNR and simulated-payment contract. All
payment operations are simulations; these endpoints do not contact a bank or
payment gateway and must not collect banking credentials.

## Public PNR enquiry

`GET /api/bookings/pnr/{pnr}` — no authentication required.

Confirmed bookings and previously paid bookings later cancelled with payment
status `REFUNDED` or `REFUND_REQUIRED` are eligible for public enquiry. A PNR
may already be assigned while a booking is pending payment, but that does not
make the booking publicly visible. A never-paid booking remains private even
if it is later cancelled. Pending, expired, missing, or otherwise ineligible
bookings return the same `404 Not Found` response.

Example response:

```json
{
  "pnr": "1234567890",
  "trainNumber": "12951",
  "trainName": "Rajdhani Express",
  "fromStationCode": "NDLS",
  "fromStationName": "New Delhi",
  "toStationCode": "BCT",
  "toStationName": "Mumbai Central",
  "journeyDate": "2026-06-10",
  "departureTime": "16:55:00",
  "arrivalTime": "08:35:00",
  "bookingStatus": "CONFIRMED",
  "passengers": [
    {
      "passengerNumber": 1,
      "maskedName": "A**** E******",
      "coachNumber": "B1",
      "seatNumber": 12,
      "seatType": "WINDOW",
      "bookingStatus": "CONFIRMED"
    }
  ]
}
```

The public response intentionally omits booking references, user identifiers,
usernames, payment state, fare, age, gender, and unmasked passenger names.
Authenticated owners and administrators retain the existing full
`BookingDetailResponseDTO` response.

## Simulated payment confirmation

`POST /api/bookings/{bookingRef}/simulated/success` — authenticated booking
owner or administrator.

The amount is the backend-persisted booking amount, available before
confirmation from `GET /api/bookings/{bookingRef}/simulated`. The client must
show that amount and obtain explicit confirmation before posting success.

Request:

```json
{
  "idempotencyKey": "client-generated-unique-key",
  "paymentMethod": "UPI"
}
```

Supported `paymentMethod` values are `UPI`, `CARD`, and `NETBANKING`. Existing
clients may continue sending the prior `reason` values `SIMULATED_UPI`,
`SIMULATED_CARD`, or `SIMULATED_NETBANKING`; those map to the same persisted
method names. Omitting both fields retains the legacy `SIMULATED` method label.
Reusing an idempotency key with a different method returns `409 Conflict`.

The response includes the backend transaction reference, payment method,
persisted amount, payment status, and resulting booking status. On successful
simulation the backend, in the existing locked transaction, records the
payment and changes the booking and held allocations to confirmed/booked.
Retries with the same key and method return the persisted transaction response;
they do not create another booking.

`POST /api/bookings/{bookingRef}/simulated/failure` remains authenticated and
continues to record a simulated failure without confirming the booking.
`idempotencyKey` remains required. Its optional `paymentMethod` accepts the
same values as the success endpoint. A failed key cannot be reused for a
success attempt; retry with a new key.

## Errors

Errors use the existing `ApiErrorResponse` structure (`status`, `error`,
`message`, and `path`):

- `400 Bad Request` — malformed PNR/payment method, missing idempotency key,
  or expired seat hold.
- `401 Unauthorized` — protected payment request without valid authentication.
- `403 Forbidden` — authenticated user is not the booking owner or an admin.
- `404 Not Found` — missing booking or publicly ineligible PNR.
- `409 Conflict` — invalid booking state or idempotency-method conflict.
- `429 Too Many Requests` — PNR enquiry limit exceeded; includes `Retry-After`.

## Forwarded client IP trust

Both `server.forward-headers-strategy` settings are `none`. The application
uses the immediate servlet peer address unless that peer belongs to a CIDR
explicitly configured with `RAILWAY_TRUSTED_PROXY_CIDRS`. Only then does it
walk `X-Forwarded-For` from the right, stopping at the first untrusted hop.
Malformed chains fall back to the immediate peer.

The trusted CIDR setting is empty by default. Render's exact proxy topology
and source ranges have not been independently verified; operators must verify
the actual edge-to-service path and configure only its trusted proxy CIDRs
before enabling forwarded-address trust. Do not use wildcard or client-
controlled ranges. With no trusted ranges, proxied clients share the observed
immediate-peer limiter identity.
