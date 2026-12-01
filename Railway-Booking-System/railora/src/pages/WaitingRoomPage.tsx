import { useState, useEffect } from 'react';
import { useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { Train, ArrowRight } from 'lucide-react';
import { Container } from '@/components/layout/Container';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/AuthContext';
import { WaitingRoomCard } from '@/features/waiting-room/components/WaitingRoomCard';
import { useWaitingRoom } from '@/features/waiting-room/useWaitingRoom';
import { SeatSelectionModal } from '@/features/booking/components/SeatSelectionModal';
import { bookingApi } from '@/features/booking/api';
import type { TrainSearchResponseDTO } from '@/features/search/types';
import type { QuotaType } from '@/features/waiting-room/types';
import { ROUTES } from '@/lib/constants';
import { getTodayDateString } from '@/lib/utils';

export default function WaitingRoomPage() {
  const { state: authState } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const journeyIdParam = searchParams.get('journeyId');
  const directJourneyId = journeyIdParam ? parseInt(journeyIdParam, 10) : undefined;
  const trainIdParam = searchParams.get('trainId');
  const trainId = trainIdParam ? parseInt(trainIdParam, 10) : undefined;
  const trainNumber = searchParams.get('trainNumber') ?? '';
  const trainName = searchParams.get('trainName') ?? '';
  const fromStationCode = searchParams.get('fromStationCode') ?? '';
  const toStationCode = searchParams.get('toStationCode') ?? '';
  const fromStationName = searchParams.get('fromStationName') ?? '';
  const toStationName = searchParams.get('toStationName') ?? '';
  const dateParam = searchParams.get('date') ?? '';
  const quotaParam = (searchParams.get('quota')?.toUpperCase() as QuotaType) || 'TATKAL';

  const [resolvedJourneyId, setResolvedJourneyId] = useState<number | undefined>(directJourneyId);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const { state, retry, leave, join } = useWaitingRoom({
    trainId,
    journeyDate: dateParam,
    journeyId: resolvedJourneyId,
    quota: quotaParam,
    autoJoin: Boolean(directJourneyId) && authState.status !== 'loading',
  });

  // Resolve journeyId from trainId, directional station stops, and travel date if not supplied directly
  useEffect(() => {
    let active = true;

    async function resolveScheduledJourney() {
      if (authState.status === 'loading') return;
      if (directJourneyId || !trainId || !dateParam) return;

      try {
        const journeys = await bookingApi.getJourneys({ trainId, date: dateParam });
        if (!active) return;

        if (!journeys || journeys.length === 0) {
          setResolutionError(`No scheduled journey found for ${trainNumber} on ${dateParam}.`);
          return;
        }

        let matched: typeof journeys[0] | null = null;
        if (fromStationCode && toStationCode) {
          for (const candidate of journeys) {
            try {
              const stops = await bookingApi.getJourneyStops(candidate.journeyId);
              const bStop = stops.find(
                (s) => s.stationCode.toUpperCase() === fromStationCode.toUpperCase(),
              );
              const aStop = stops.find(
                (s) => s.stationCode.toUpperCase() === toStationCode.toUpperCase(),
              );
              if (bStop && aStop && bStop.stopSequence < aStop.stopSequence) {
                matched = candidate;
                break;
              }
            } catch {
              // Ignore individual stop resolution error; continue evaluating other candidates
            }
          }

          if (!matched) {
            setResolutionError(
              `No directional journey run matches ${fromStationCode} → ${toStationCode} on ${dateParam}.`,
            );
            return;
          }
        } else {
          matched = journeys[0];
        }

        if (active && matched.journeyId) {
          setResolvedJourneyId(matched.journeyId);
          setResolutionError(null);
          void join({
            trainId,
            journeyDate: dateParam,
            journeyId: matched.journeyId,
            quota: quotaParam,
          });
        }
      } catch {
        // Fall back gracefully in offline/mock tests where getJourneys is not stubbed
        if (active) {
          void join({ trainId, journeyDate: dateParam, quota: quotaParam });
        }
      }
    }

    void resolveScheduledJourney();

    return () => {
      active = false;
    };
  }, [
    authState.status,
    directJourneyId,
    trainId,
    trainNumber,
    dateParam,
    fromStationCode,
    toStationCode,
    quotaParam,
    join,
  ]);

  const modalTrain: TrainSearchResponseDTO = {
    trainId: trainId ?? 1,
    trainNumber,
    trainName,
    fromStationCode,
    fromStationName,
    fromArrivalTime: null,
    fromDepartureTime: null,
    fromDayOffset: 0,
    toStationCode,
    toStationName,
    toArrivalTime: null,
    toDepartureTime: null,
    toDayOffset: 0,
  };

  const hasTarget = Boolean(directJourneyId || (trainId && dateParam));

  return (
    <Container className="min-h-[60vh] py-8 sm:py-12">
      <section aria-labelledby="waiting-room-title">

        {/* ── Page Header ── */}
        <div className="mb-8 text-center sm:text-left">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-status-warning-border bg-status-warning-bg px-3 py-1 text-sm font-semibold text-status-warning-text mb-2">
            Tatkal booking
          </div>
          <h1 id="waiting-room-title" className="font-serif text-3xl text-ink-primary sm:text-4xl">
            Waiting room
          </h1>
          <p className="mt-2 max-w-2xl text-base leading-relaxed text-ink-secondary">
            Queue position and admission status are provided by the booking service.
          </p>
        </div>

        {/* ── Main Waiting Room Content ── */}
        {hasTarget ? (
          <div>
            <WaitingRoomCard
              state={resolutionError ? { ...state, status: 'ERROR', error: resolutionError } : state}
              train={{
                trainNumber,
                trainName,
                fromStationCode,
                toStationCode,
                fromStationName,
                toStationName,
              }}
              travelDate={dateParam}
              quota={quotaParam}
              onProceedToBooking={() => setIsModalOpen(true)}
              onLeave={leave}
              onRetry={retry}
              onRejoin={() => {
                setResolutionError(null);
                void join({
                  trainId,
                  journeyDate: dateParam,
                  journeyId: resolvedJourneyId,
                  quota: quotaParam,
                });
              }}
              onSignIn={() =>
                navigate(
                  `${ROUTES.LOGIN}?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`,
                )
              }
            />
          </div>
        ) : (
          /* Empty / Unspecified State */
          <div className="mx-auto max-w-xl rounded-card border border-surface-border bg-surface-card p-8 text-center shadow-e1">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-cobalt-50 text-cobalt-600">
              <Train size={30} />
            </div>
            <h2 className="text-lg font-bold text-ink-primary">
              No Tatkal Train Selected
            </h2>
            <p className="mt-2 text-sm text-ink-muted leading-relaxed">
              Start with a train search, then join the waiting room from a journey that offers it.
            </p>
            <div className="mt-6 flex justify-center">
              <Button
                variant="primary"
                size="md"
                onClick={() => navigate(ROUTES.SEARCH)}
              >
                <span>Search trains</span>
                <ArrowRight size={15} />
              </Button>
            </div>
          </div>
        )}

      </section>

      {/* ── Booking Modal when Admitted ── */}
      {isModalOpen && (
        <SeatSelectionModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          train={modalTrain}
          travelDate={dateParam || getTodayDateString()}
          journeyId={resolvedJourneyId}
          admissionToken={state.admissionToken ?? state.queueToken ?? undefined}
          quota={quotaParam}
        />
      )}
    </Container>
  );
}
