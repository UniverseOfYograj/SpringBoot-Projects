import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  Train,
  Calendar,
  Clock,
  Ticket,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RefreshCw,
  LogOut,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent } from '@/components/ui/Card';
import { useAuth } from '@/features/auth/AuthContext';
import { ProtectedSessionGate } from '@/features/auth/ProtectedSessionGate';
import { bookingApi } from '@/features/booking/api';
import { clearPaymentAttempt, getOrCreatePaymentAttempt } from '@/features/booking/paymentAttempt';
import {
  isMockPaymentEnabled,
  isRazorpayCheckoutEnabled,
  isSimulatedPaymentEnabled,
  openRazorpayCheckout,
} from '@/features/booking/razorpayCheckout';
import { PnrEnquiry } from '@/features/booking/components/PnrEnquiry';
import { SimulatedCheckoutModal } from '@/features/booking/components/SimulatedCheckoutModal';
import { HighSpeedTrainLoader } from '@/components/ui/HighSpeedTrainLoader';
import type { BookingDetailResponseDTO } from '@/features/booking/types';
import { ROUTES } from '@/lib/constants';
import { Container } from '@/components/layout/Container';

export default function BookingsPage() {
  const { state: authState, logoutAll } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = location.pathname === '/pnr' || searchParams.get('tab') === 'pnr' ? 'pnr' : 'history';
  const initialPnr = searchParams.get('pnr') || undefined;

  const [bookings, setBookings] = useState<BookingDetailResponseDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [signingOutAll, setSigningOutAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [payingRef, setPayingRef] = useState<string | null>(null);
  const [cancellingRef, setCancellingRef] = useState<string | null>(null);
  const [confirmCancelBooking, setConfirmCancelBooking] = useState<BookingDetailResponseDTO | null>(null);
  const [simulatedCheckoutBooking, setSimulatedCheckoutBooking] = useState<BookingDetailResponseDTO | null>(null);
  const paymentsInFlight = useRef(new Set<string>());

  async function loadBookings() {
    if (authState.status === 'loading') {
      setLoading(true);
      return;
    }

    if (authState.status !== 'authenticated') {
      setBookings([]);
      setConfirmCancelBooking(null);
      setSimulatedCheckoutBooking(null);
      setError(null);
      setSuccessMessage(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await bookingApi.getBookingHistory(0, 20);
      setBookings(response.content || []);
    } catch {
      setError('Unable to load your bookings right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBookings();
  }, [authState.status]);

  async function handleCompletePayment(bookingRef: string) {
    if (paymentsInFlight.current.has(bookingRef)) return;
    paymentsInFlight.current.add(bookingRef);
    setPayingRef(bookingRef);
    setError(null);
    try {
      if (isRazorpayCheckoutEnabled()) {
        const booking = bookings.find((item) => item.bookingRef === bookingRef);
        if (!booking?.amount || booking.amount <= 0) {
          throw new Error('A server-calculated fare is not available for this booking yet.');
        }
        const order = await bookingApi.createRazorpayOrder(bookingRef);
        const checkoutResponse = await openRazorpayCheckout(order);
        const verification = await bookingApi.verifyRazorpayPayment(bookingRef, checkoutResponse);
        await loadBookings();
        if (verification.paymentStatus === 'SUCCESS' && verification.bookingStatus === 'CONFIRMED') {
          setSuccessMessage(`Payment for ${bookingRef} was verified and the booking is confirmed.`);
        } else {
          setError(verification.message || 'Payment is pending confirmation. Refresh your booking status shortly.');
        }
        return;
      }

      if (!isMockPaymentEnabled()) {
        throw new Error('No payment provider is configured for this environment.');
      }

      const attempt = getOrCreatePaymentAttempt(bookingRef, false);
      const res = await bookingApi.payBooking(bookingRef, attempt);

      if (res.paymentStatus === 'FAILED') {
        clearPaymentAttempt(bookingRef);
        setError(`Payment for ${bookingRef} failed: ${res.message || 'Transaction was declined.'}`);
        if (res.bookingStatus !== 'PENDING_PAYMENT') {
          await loadBookings();
        }
      } else {
        clearPaymentAttempt(bookingRef);
        await loadBookings();
      }
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { message?: string } } }).response?.data?.message
          : null;
      setError(
        msg ||
          (err instanceof Error ? err.message : null) ||
          'Payment processing failed. Please check your connection and try again.',
      );
    } finally {
      paymentsInFlight.current.delete(bookingRef);
      setPayingRef(null);
    }
  }

  async function handleConfirmCancel(bookingRef: string) {
    setCancellingRef(bookingRef);
    setError(null);
    setSuccessMessage(null);
    try {
      await bookingApi.cancelBooking(bookingRef);
      setSuccessMessage(`Booking ${bookingRef} has been cancelled successfully. Seat allocation has been released.`);
      setConfirmCancelBooking(null);
      await loadBookings();
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { message?: string } } }).response?.data?.message
          : null;
      setError(
        msg ||
          (err instanceof Error ? err.message : null) ||
          'Failed to cancel booking. Please try again.',
      );
      setConfirmCancelBooking(null);
    } finally {
      setCancellingRef(null);
    }
  }

  async function handleLogoutAll() {
    setSigningOutAll(true);
    setError(null);
    try {
      await logoutAll();
    } catch {
      setError('Unable to sign out all devices right now. Please try again.');
    } finally {
      setSigningOutAll(false);
    }
  }

  return (
    <Container as="section" className="py-8 sm:py-12">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-surface-border pb-6">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink-primary tracking-tight">
              {currentTab === 'pnr' ? 'PNR Status Enquiry' : 'My Bookings'}
            </h1>
            {authState.status === 'authenticated' && currentTab === 'history' && (
              <Badge variant="teal" size="sm">
                {bookings.length} {bookings.length === 1 ? 'Trip' : 'Trips'}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            {currentTab === 'pnr'
              ? 'Track real-time railway reservation status, coach and seat allocation, and journey schedule.'
              : 'Manage your booked train journeys, seat allocations, and payment confirmations.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {authState.status === 'authenticated' && currentTab === 'history' && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={loadBookings}
                disabled={loading}
                aria-label="Refresh bookings"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                Refresh
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleLogoutAll()}
                isLoading={signingOutAll}
              >
                <LogOut size={14} />
                Sign out all devices
              </Button>
            </>
          )}
          <Link to={ROUTES.SEARCH}>
            <Button variant="accent" size="sm">
              <Train size={14} />
              {currentTab === 'pnr' ? 'Search Trains' : 'Book Another Train'}
            </Button>
          </Link>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-surface-border mt-6 pb-px" role="tablist" aria-label="Bookings navigation">
        <button
          type="button"
          onClick={() => {
            if (location.pathname === ROUTES.PNR) {
              navigate(ROUTES.BOOKINGS);
            } else {
              const next = new URLSearchParams(searchParams);
              next.delete('tab');
              next.delete('pnr');
              setSearchParams(next);
            }
          }}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-interact ${
            currentTab === 'history'
              ? 'border-cobalt-500 text-cobalt-600 bg-cobalt-50/40 rounded-t-lg'
              : 'border-transparent text-ink-muted hover:text-ink-primary hover:border-surface-border'
          }`}
          aria-selected={currentTab === 'history'}
          role="tab"
          id="tab-history"
          aria-controls="panel-history"
        >
          <Ticket size={16} />
          <span>My Bookings</span>
          {authState.status === 'authenticated' && (
            <Badge variant={currentTab === 'history' ? 'teal' : 'neutral'} size="sm">
              {bookings.length}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            const next = new URLSearchParams(searchParams);
            next.set('tab', 'pnr');
            setSearchParams(next);
          }}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-interact ${
            currentTab === 'pnr'
              ? 'border-cobalt-500 text-cobalt-600 bg-cobalt-50/40 rounded-t-lg'
              : 'border-transparent text-ink-muted hover:text-ink-primary hover:border-surface-border'
          }`}
          aria-selected={currentTab === 'pnr'}
          role="tab"
          id="tab-pnr"
          aria-controls="panel-pnr"
        >
          <Search size={16} />
          <span>PNR Status Enquiry</span>
        </button>
      </div>

      {currentTab === 'pnr' ? (
        <div id="panel-pnr" role="tabpanel" aria-labelledby="tab-pnr" className="mt-6">
          <PnrEnquiry
            initialPnr={initialPnr}
            onClear={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('pnr');
              setSearchParams(next);
            }}
          />
        </div>
      ) : (
        <div id="panel-history" role="tabpanel" aria-labelledby="tab-history">
          <ProtectedSessionGate
            title="Sign in to view your bookings"
            description="Access your confirmed railway tickets, monitor reservation statuses, and view complete trip details."
            redirectPath={ROUTES.BOOKINGS}
          >
          {error && (
            <div
              role="alert"
              className="mt-6 flex items-center justify-between rounded-xl border border-status-danger-border bg-status-danger-bg p-4 text-sm text-status-danger-text"
            >
              <div className="flex items-center gap-2">
                <AlertCircle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-status-danger-text/80 hover:text-status-danger-text text-xs font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="mt-6 flex items-center justify-between rounded-xl border border-status-success-border bg-status-success-bg p-4 text-sm text-status-success-text"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 size={18} className="text-status-success-text shrink-0" />
                <span>{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-status-success-text/80 hover:text-status-success-text text-xs font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-8">
              <HighSpeedTrainLoader
                message="Retrieving official IRCTC & Railora reservations…"
                speed="380 km/h"
                compact
              />
            </div>
          ) : bookings.length === 0 ? (
            <div className="mt-12 rounded-2xl border border-dashed border-surface-border p-12 text-center bg-surface-card">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-surface-muted text-ink-muted mb-3">
                <Ticket size={24} />
              </div>
              <h2 className="text-lg font-bold text-ink-primary">No bookings found</h2>
              <p className="mt-1 text-sm text-ink-muted">
                You don't have any booked journeys yet. Search available trains to make your first reservation.
              </p>
              <div className="mt-6">
                <Link to={ROUTES.SEARCH}>
                  <Button variant="accent" size="md">
                    Search Trains
                    <ArrowRight size={15} />
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {bookings.map((b) => {
                const isConfirmed = b.bookingStatus === 'CONFIRMED';
                const isPendingPayment = b.bookingStatus === 'PENDING_PAYMENT';
                const isCancelled = b.bookingStatus === 'CANCELLED';

                return (
                  <Card
                    key={b.bookingId}
                    className="overflow-hidden border border-surface-border hover:shadow-card transition-interact"
                  >
                    <CardContent className="p-5 sm:p-6">
                      {/* Card top banner */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border/60 pb-4">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              if (b.pnr) {
                                const next = new URLSearchParams(searchParams);
                                next.set('tab', 'pnr');
                                next.set('pnr', b.pnr);
                                setSearchParams(next);
                              }
                            }}
                            title={b.pnr ? 'Check PNR Status' : undefined}
                            className={`font-mono text-xs font-bold text-ink-primary bg-surface-muted border border-surface-border px-2.5 py-1 rounded-md ${
                              b.pnr ? 'hover:bg-surface-subtle cursor-pointer transition-colors' : ''
                            }`}
                          >
                            {b.pnr ? `PNR: ${b.pnr}` : `Ref: ${b.bookingRef}`}
                          </button>
                          <span className="font-bold text-ink-primary text-base">
                            {b.trainNumber} — {b.trainName}
                          </span>
                        </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        variant={isConfirmed ? 'teal' : isPendingPayment ? 'navy' : isCancelled ? 'danger' : 'neutral'}
                        size="sm"
                      >
                        {b.bookingStatus}
                      </Badge>
                      <span className="text-xs font-mono font-medium uppercase px-2 py-0.5 rounded bg-surface-muted text-ink-secondary border border-surface-border/60">
                        {b.paymentStatus}
                      </span>
                    </div>
                  </div>

                  {/* Route & Seat Details */}
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
                    {/* From Station */}
                    <div className="sm:col-span-3">
                      <span className="text-xs text-ink-muted">Origin</span>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="font-mono text-base font-bold text-ink-primary">
                          {b.fromStationCode}
                        </span>
                        <span className="text-xs text-ink-secondary truncate">
                          {b.fromStationName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-xs text-ink-muted mt-1">
                        <Clock size={12} className="text-cobalt-500" />
                        <span>{b.departureTime}</span>
                      </div>
                    </div>

                    {/* Middle Line */}
                    <div className="sm:col-span-3 flex flex-col items-center justify-center">
                      <div className="flex items-center gap-1 text-xs text-ink-muted">
                        <Calendar size={12} className="text-cobalt-500" />
                        <span>{b.journeyDate}</span>
                      </div>
                      <div className="relative flex w-full max-w-[120px] items-center my-1.5">
                        <div className="h-2 w-2 rounded-full border border-cobalt-500 bg-cobalt-500" />
                        <div className="h-0.5 flex-1 bg-surface-subtle mx-1" />
                        <ArrowRight size={12} className="text-cobalt-500" />
                        <div className="h-2 w-2 rounded-full border border-cobalt-600 bg-cobalt-600" />
                      </div>
                    </div>

                    {/* To Station */}
                    <div className="sm:col-span-3">
                      <span className="text-xs text-ink-muted">Destination</span>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="font-mono text-base font-bold text-ink-primary">
                          {b.toStationCode}
                        </span>
                        <span className="text-xs text-ink-secondary truncate">
                          {b.toStationName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-xs text-ink-muted mt-1">
                        <Clock size={12} className="text-cobalt-500" />
                        <span>{b.arrivalTime}</span>
                      </div>
                    </div>

                    {/* Berth & Fare details */}
                    <div className="sm:col-span-3 sm:border-l sm:border-surface-border/60 sm:pl-4 flex flex-col justify-center">
                      <div className="flex items-center justify-between sm:justify-start sm:gap-2">
                        <span className="text-xs text-ink-muted">
                          {b.passengers && b.passengers.length > 1 ? 'Seats:' : 'Berth:'}
                        </span>
                        <span className="font-mono text-sm font-bold text-ink-primary">
                          {b.passengers && b.passengers.length > 1
                            ? `${b.passengers.length} berths (Coach ${b.coachNumber})`
                            : `Coach ${b.coachNumber}, #${b.seatNumber}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between sm:justify-start sm:gap-2 mt-1">
                        <span className="text-xs text-ink-muted">Amount:</span>
                        <span className="font-mono text-sm font-bold text-cobalt-600">
                          {b.amount != null ? `₹${b.amount.toFixed(2)}` : 'Unavailable'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Passenger Roster (if multi-passenger or passengers present) */}
                  {b.passengers && b.passengers.length > 0 && (
                    <div className="mt-4 border-t border-surface-border/60 pt-3">
                      <div className="text-xs font-semibold text-ink-secondary mb-2 flex items-center justify-between">
                        <span>Passenger Roster ({b.passengers.length})</span>
                        <span className="font-normal text-ink-muted">Coach {b.coachNumber}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {b.passengers.map((p) => (
                          <div
                            key={p.passengerId}
                            className="rounded-lg bg-surface-subtle/40 border border-surface-border p-2.5 text-xs"
                          >
                            <div className="font-semibold text-ink-primary flex items-center justify-between">
                              <span className="truncate">{p.fullName}</span>
                              <span className="font-mono text-cobalt-600 font-bold ml-1">
                                #{p.seatNumber}
                              </span>
                            </div>
                            <div className="text-xs text-ink-muted mt-0.5 flex items-center gap-2">
                              <span>
                                {p.gender}, {p.age} yrs
                              </span>
                              {p.berthPreference && (
                                <span className="uppercase text-xs bg-surface-card px-1.5 py-0.5 rounded border border-surface-border text-ink-secondary">
                                  {p.berthPreference}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Pending payment action */}
                  {isPendingPayment && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-status-warning-border/40 pt-3 bg-status-warning-bg/40 -mx-5 -mb-5 px-5 py-3">
                      <span className="text-xs text-status-warning-text flex items-center gap-1.5">
                        <AlertCircle size={14} className="text-status-warning-text shrink-0" />
                        Payment pending for this reserved seat. Complete payment to secure booking.
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmCancelBooking(b)}
                          aria-label={`Cancel booking ${b.bookingRef}`}
                        >
                          Cancel Booking
                        </Button>
                        {isSimulatedPaymentEnabled() && (
                          <Button
                            variant="accent"
                            size="sm"
                            onClick={() => setSimulatedCheckoutBooking(b)}
                            aria-label={`Demo checkout for ${b.bookingRef}`}
                          >
                            <CreditCard size={14} />
                            Demo Checkout
                          </Button>
                        )}
                        {!isSimulatedPaymentEnabled() && (
                          <Button
                            variant="accent"
                            size="sm"
                            onClick={() => handleCompletePayment(b.bookingRef)}
                            isLoading={payingRef === b.bookingRef}
                            disabled={
                              (!isRazorpayCheckoutEnabled() && !isMockPaymentEnabled())
                              || (isRazorpayCheckoutEnabled() && (!b.amount || b.amount <= 0))
                            }
                          >
                            <CreditCard size={14} />
                            {isRazorpayCheckoutEnabled()
                              ? 'Pay with Razorpay'
                              : isMockPaymentEnabled()
                                ? 'Pay Now'
                                : 'Payments unavailable'}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {isConfirmed && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-surface-border/40 pt-3">
                      <div className="flex items-center gap-1 text-xs text-cobalt-600">
                        <CheckCircle2 size={12} />
                        Confirmed reservation. Carry valid photo ID during travel.
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmCancelBooking(b)}
                        aria-label={`Cancel booking ${b.bookingRef}`}
                      >
                        Cancel Ticket
                      </Button>
                    </div>
                  )}

                  {isCancelled && (
                    <div className="mt-4 flex items-center gap-1.5 text-xs text-status-danger-text border-t border-surface-border/40 pt-2 font-medium">
                      <AlertCircle size={13} className="text-status-danger-text shrink-0" />
                      This booking has been cancelled and the reserved seat has been released.
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
          </ProtectedSessionGate>
        </div>
      )}

      {/* Cancellation Confirmation Modal */}
      {confirmCancelBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/60   "
        >
          <div className="relative w-full max-w-lg rounded-2xl border border-surface-border bg-surface-card p-6 shadow-modal">
            <div className="flex items-center justify-between border-b border-surface-border/60 pb-3">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertCircle size={20} />
                <h3 id="cancel-modal-title" className="text-lg font-bold text-ink-primary">
                  Confirm Cancellation
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmCancelBooking(null)}
                className="text-ink-muted hover:text-ink-primary p-1 rounded-md text-sm font-bold"
                aria-label="Close cancellation modal"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <p className="text-ink-secondary">
                Are you sure you want to cancel your reservation for{' '}
                <strong className="text-ink-primary">
                  {confirmCancelBooking.trainName} ({confirmCancelBooking.trainNumber})
                </strong>
                ?
              </p>

              <div className="rounded-xl border border-surface-border bg-surface-muted p-3 text-xs space-y-1.5 font-mono text-ink-secondary">
                <div>
                  {confirmCancelBooking.pnr ? (
                    <>
                      PNR: <strong className="text-ink-primary">{confirmCancelBooking.pnr}</strong>
                    </>
                  ) : (
                    <>
                      Ref: <strong className="text-ink-primary">{confirmCancelBooking.bookingRef}</strong>
                    </>
                  )}
                </div>
                <div>
                  Route: {confirmCancelBooking.fromStationCode} → {confirmCancelBooking.toStationCode} on{' '}
                  {confirmCancelBooking.journeyDate}
                </div>
                <div>
                  {confirmCancelBooking.passengers && confirmCancelBooking.passengers.length > 1 ? (
                    <>
                      Seats: Coach {confirmCancelBooking.coachNumber}, {confirmCancelBooking.passengers.length} berths ({confirmCancelBooking.passengers.map((p) => `#${p.seatNumber}`).join(', ')})
                    </>
                  ) : (
                    <>
                      Berth: Coach {confirmCancelBooking.coachNumber}, #{confirmCancelBooking.seatNumber} ({confirmCancelBooking.seatType})
                    </>
                  )}
                </div>
              </div>

              {confirmCancelBooking.bookingStatus === 'CONFIRMED' && (
                <div className="rounded-xl border border-status-warning-border bg-status-warning-bg p-3 text-xs text-status-warning-text">
                  <div className="font-semibold flex items-center gap-1.5 mb-1">
                    <AlertCircle size={14} className="text-status-warning-text shrink-0" />
                    <span>Seat Release &amp; Refund Notice</span>
                  </div>
                  <p className="text-xs leading-relaxed text-status-warning-text/90">
                    Your seat will be immediately released and returned to general availability for other travelers.
                    Note: Automated refunds are not supported by the mock payment gateway in this version.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-surface-border/60 pt-4">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setConfirmCancelBooking(null)}
                disabled={cancellingRef !== null}
              >
                Keep Booking
              </Button>
              <Button
                variant="danger"
                size="md"
                onClick={() => handleConfirmCancel(confirmCancelBooking.bookingRef)}
                isLoading={cancellingRef === confirmCancelBooking.bookingRef}
              >
                Confirm Cancellation
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Simulated Demo Checkout Modal */}
      {simulatedCheckoutBooking && (
        <SimulatedCheckoutModal
          isOpen={Boolean(simulatedCheckoutBooking)}
          onClose={() => setSimulatedCheckoutBooking(null)}
          bookingRef={simulatedCheckoutBooking.bookingRef}
          initialSummary={{
            bookingRef: simulatedCheckoutBooking.bookingRef,
            bookingId: simulatedCheckoutBooking.bookingId,
            pnr: simulatedCheckoutBooking.pnr,
            journeyId: simulatedCheckoutBooking.journeyId,
            trainNumber: simulatedCheckoutBooking.trainNumber,
            trainName: simulatedCheckoutBooking.trainName,
            fromStationCode: simulatedCheckoutBooking.fromStationCode,
            fromStationName: simulatedCheckoutBooking.fromStationName,
            toStationCode: simulatedCheckoutBooking.toStationCode,
            toStationName: simulatedCheckoutBooking.toStationName,
            journeyDate: simulatedCheckoutBooking.journeyDate,
            departureTime: simulatedCheckoutBooking.departureTime,
            arrivalTime: simulatedCheckoutBooking.arrivalTime,
            coachNumber: simulatedCheckoutBooking.coachNumber,
            coachType: simulatedCheckoutBooking.coachType,
            seatNumber: simulatedCheckoutBooking.seatNumber,
            seatType: simulatedCheckoutBooking.seatType,
            amount: simulatedCheckoutBooking.amount,
            bookingStatus: simulatedCheckoutBooking.bookingStatus,
            paymentStatus: simulatedCheckoutBooking.paymentStatus,
          }}
          onSuccess={() => {
            void loadBookings();
          }}
          onFailure={() => {
            void loadBookings();
          }}
        />
      )}
    </Container>
  );
}
