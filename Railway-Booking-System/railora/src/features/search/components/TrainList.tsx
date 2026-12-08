import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertTriangle, Train, ArrowRight, RefreshCw, Compass, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ContinuousTrainLoader } from '@/components/ui/ContinuousTrainLoader';
import { Modal } from '@/components/ui/Modal';
import { ROUTES } from '@/lib/constants';
import { TrainCard } from './TrainCard';
import { TrainCardSkeleton } from './TrainCardSkeleton';
import type { TrainSearchResponseDTO } from '../types';
import type { JourneyDTO } from '@/features/booking/types';
import { useOperationalJourneys } from '../hooks/useOperationalJourneys';
import {
  formatTravelDate,
  getTimeOfDay,
  shiftTravelDate,
  TIME_OF_DAY_OPTIONS,
  type TimeOfDay,
} from '../utils';

export interface TrainListProps {
  trains?: TrainSearchResponseDTO[];
  isLoading: boolean;
  isFetching?: boolean;
  isError: boolean;
  error?: Error | null;
  onRetry: () => void;
  hasSearched: boolean;
  fromCode?: string;
  toCode?: string;
  searchQuery?: string;
  travelDate?: string;
  journeys?: JourneyDTO[];
  onSwapAndSearch?: () => void;
  validationError?: string | null;
  autoOpenTrain?: string;
  onDateChange?: (date: string) => void;
}

export function TrainList({
  trains,
  isLoading,
  isFetching = false,
  isError,
  error,
  onRetry,
  hasSearched,
  fromCode = '',
  toCode = '',
  searchQuery = '',
  travelDate,
  journeys,
  onSwapAndSearch,
  validationError,
  autoOpenTrain,
  onDateChange,
}: TrainListProps) {
  const [departurePeriods, setDeparturePeriods] = useState<TimeOfDay[]>([]);
  const [arrivalPeriods, setArrivalPeriods] = useState<TimeOfDay[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { journeys: fetchedJourneys, findJourney } = useOperationalJourneys(
    travelDate,
    { enabled: !journeys && Boolean(travelDate) },
  );

  const activeJourneys = journeys ?? fetchedJourneys;
  const activeFilterCount = departurePeriods.length + arrivalPeriods.length;
  const filteredTrains = useMemo(
    () =>
      (trains ?? []).filter((train) => {
        const departure = getTimeOfDay(train.fromDepartureTime ?? train.fromArrivalTime);
        const arrival = getTimeOfDay(train.toArrivalTime ?? train.toDepartureTime);
        return (
          (!departurePeriods.length || (departure !== null && departurePeriods.includes(departure))) &&
          (!arrivalPeriods.length || (arrival !== null && arrivalPeriods.includes(arrival)))
        );
      }),
    [trains, departurePeriods, arrivalPeriods],
  );

  useEffect(() => {
    setDeparturePeriods([]);
    setArrivalPeriods([]);
    setFiltersOpen(false);
  }, [fromCode, toCode, searchQuery]);

  const togglePeriod = (
    value: TimeOfDay,
    setSelected: Dispatch<SetStateAction<TimeOfDay[]>>,
  ) => {
    setSelected((current) =>
      current.includes(value)
        ? current.filter((period) => period !== value)
        : [...current, value],
    );
  };

  const clearFilters = () => {
    setDeparturePeriods([]);
    setArrivalPeriods([]);
  };

  // ── 1. Initial / Guidance State (Before search is triggered) ──
  if (!hasSearched) {
    return (
      <div className="rounded-2xl border border-surface-border bg-surface-card p-8 sm:p-12 text-center shadow-e1">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-cobalt-200 bg-cobalt-50 text-cobalt-600">
          <Compass size={28} aria-hidden="true" />
        </div>
        <h3 className="text-xl font-bold text-ink-primary tracking-tight">
          Ready to explore train schedules
        </h3>
        <p className="mx-auto mt-2 max-w-md text-base leading-relaxed text-ink-secondary">
          Choose your origin, destination and travel date to see scheduled direct services.
        </p>
      </div>
    );
  }

  // ── 2. Validation Error State (Invalid URL params or same-station selection) ──
  if (validationError) {
    return (
      <div
        role="alert"
        aria-live="polite"
        className="rounded-2xl border border-status-danger-border bg-status-danger-bg p-8 sm:p-10 text-center shadow-e1"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-status-danger-text mb-4">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h3 className="text-lg font-bold text-status-danger-text">
          Invalid Search Parameters
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-ink-secondary leading-relaxed">
          {validationError}
        </p>
      </div>
    );
  }

  // ── 3. Loading State (Accurate Skeleton Cards matching exact layout) ──
  if (isLoading) {
    return (
      <section
        role="status"
        aria-busy="true"
        aria-live="polite"
        className="space-y-4"
        aria-label="Searching for trains"
      >
        <div className="rounded-card border border-surface-border bg-surface-card p-6 shadow-e1">
          <ContinuousTrainLoader
            from={fromCode || undefined}
            to={toCode || undefined}
            message={
              fromCode && toCode
                ? `Searching trains from ${fromCode} to ${toCode}…`
                : 'Searching scheduled trains…'
            }
          />
        </div>
        <div className="space-y-4 opacity-90">
          <TrainCardSkeleton />
          <TrainCardSkeleton />
          <TrainCardSkeleton />
        </div>
      </section>
    );
  }

  // ── 4. Error State (Backend / Network Failure) ──
  if (isError) {
    const is401 = axios.isAxiosError(error) && error.response?.status === 401;
    const isNetworkOr5xx = axios.isAxiosError(error) && (!error.response || error.response.status >= 500);
    const responseMessage = axios.isAxiosError<{ message?: string }>(error)
      ? error.response?.data?.message
      : undefined;

    const errorTitle = is401
      ? 'Authentication Required'
      : isNetworkOr5xx
      ? 'Search Service Temporarily Unavailable'
      : 'Train Search Unavailable';

    const errorMessage = is401
      ? 'Your current session has expired or requires authentication to access train search.'
      : responseMessage ||
        error?.message ||
        'We could not connect to train search. Check your connection and try again.';

    return (
      <section
        role="alert"
        aria-live="assertive"
        className="rounded-2xl border border-status-danger-border bg-status-danger-bg p-8 sm:p-10 text-center shadow-e1"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-status-danger-text mb-4">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h3 className="text-lg font-bold text-status-danger-text">
          {errorTitle}
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-ink-secondary leading-relaxed">
          {errorMessage}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {is401 ? (
            <Link to={ROUTES.LOGIN}>
              <Button variant="accent" size="md">
                Sign In to Search
              </Button>
            </Link>
          ) : (
            <Button
              variant="danger"
              size="md"
              onClick={onRetry}
              leftIcon={<RefreshCw size={16} />}
            >
              Retry Search
            </Button>
          )}
        </div>
      </section>
    );
  }

  // ── 5. Empty State (Zero results found for station pair) ──
  if (!trains || trains.length === 0) {
    return (
      <div className="rounded-2xl border border-surface-border bg-surface-card p-8 sm:p-12 text-center shadow-e1">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-muted text-ink-muted mb-4">
          <Train size={28} aria-hidden="true" />
        </div>
        <h3 className="text-xl font-bold text-ink-primary tracking-tight">
          No direct trains found
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted leading-relaxed">
          {searchQuery && (!fromCode || !toCode) ? (
            <>
              There are no scheduled direct trains matching{' '}
              <span className="font-mono font-bold text-ink-primary">"{searchQuery}"</span> in the current schedule.
            </>
          ) : (
            <>
              There are no scheduled direct routes from{' '}
              <span className="font-mono font-bold text-ink-primary">{fromCode}</span> to{' '}
              <span className="font-mono font-bold text-ink-primary">{toCode}</span> in the current schedule.
            </>
          )}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {onSwapAndSearch && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onSwapAndSearch}
              leftIcon={<ArrowRight size={14} />}
            >
              Search reverse route ({toCode} → {fromCode})
            </Button>
          )}
        </div>

        <div className="mt-8 border-t border-surface-border pt-4 text-xs text-ink-muted max-w-md mx-auto">
          Tip: Verify station codes or try searching major railway junctions such as <span className="font-mono font-semibold">NDLS</span> (New Delhi), <span className="font-mono font-semibold">HWH</span> (Howrah), or <span className="font-mono font-semibold">CSMT</span> (Mumbai).
        </div>
      </div>
    );
  }

  // ── 6. Results List (Success State) ──
  return (
    <section aria-label="Train search results" className="space-y-4">
      {/* Results Meta Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-1">
        <p
          className="text-sm font-semibold text-ink-primary"
          aria-label={
            activeFilterCount
              ? `Showing ${filteredTrains.length} of ${trains.length} direct trains`
              : searchQuery && (!fromCode || !toCode)
                ? `Found ${trains.length} direct trains matching "${searchQuery}"`
                : `Found ${trains.length} direct trains from ${fromCode} to ${toCode}`
          }
        >
          {activeFilterCount ? (
            <>
              Showing <span className="text-cobalt-600 font-bold">{filteredTrains.length}</span> of{' '}
              <span className="font-bold">{trains.length}</span> direct {trains.length === 1 ? 'train' : 'trains'}{' '}
            </>
          ) : (
            <>
              Found <span className="text-cobalt-600 font-bold">{trains.length}</span> direct {trains.length === 1 ? 'train' : 'trains'}{' '}
            </>
          )}
          {searchQuery && (!fromCode || !toCode) ? (
            <>
              matching <span className="font-mono text-navy-700 font-bold">"{searchQuery}"</span>
            </>
          ) : (
            <>
              from <span className="font-mono text-navy-700 font-bold">{fromCode}</span> to{' '}
              <span className="font-mono text-navy-700 font-bold">{toCode}</span>
            </>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {isFetching && (
            <span className="inline-flex items-center gap-1 text-xs text-cobalt-600 font-medium animate-pulse">
              <RefreshCw size={11} className="animate-spin" />
              Updating schedules…
            </span>
          )}
          {travelDate && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-surface-border bg-surface-card px-2 py-1">
              <span className="px-1 text-xs text-ink-muted">Travel date</span>
              {onDateChange && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-9 px-2"
                  disabled={!shiftTravelDate(travelDate, -1)}
                  aria-label="Previous day"
                  onClick={() => {
                    const previous = shiftTravelDate(travelDate, -1);
                    if (previous) onDateChange(previous);
                  }}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </Button>
              )}
              <time dateTime={travelDate} className="px-1 text-sm font-semibold text-ink-primary">
                {formatTravelDate(travelDate)}
              </time>
              {onDateChange && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-9 px-2"
                  disabled={!shiftTravelDate(travelDate, 1)}
                  aria-label="Next day"
                  onClick={() => {
                    const next = shiftTravelDate(travelDate, 1);
                    if (next) onDateChange(next);
                  }}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<SlidersHorizontal size={15} />}
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? 'train-time-filters' : undefined}
            aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
            onClick={() => setFiltersOpen(true)}
          >
            Filters
            {activeFilterCount > 0 && (
              <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-cobalt-100 px-1.5 text-xs font-bold text-cobalt-800">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>
      </div>

      <div className="rounded-card border border-surface-border bg-surface-card p-4 text-sm text-ink-secondary flex flex-col md:flex-row md:items-center md:justify-between gap-3 shadow-e1">
        <div className="flex items-start gap-2.5">
          <Train size={16} className="text-cobalt-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="text-ink-primary font-semibold">
              Demonstration booking service
            </p>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Seat availability and bookings are simulated for this demonstration and are not confirmed by IRCTC.
            </p>
          </div>
        </div>
        <p className="text-xs text-ink-muted self-start md:self-auto">
          Schedules for your selected route and date
        </p>
      </div>

      <Modal
        isOpen={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter schedules"
        description="Choose departure and arrival times from the timetable."
        maxWidth="md"
        placement="bottom"
        className="max-w-xl"
      >
        <div id="train-time-filters" className="space-y-5">
          {([
            ['Departure time', departurePeriods, setDeparturePeriods],
            ['Arrival time', arrivalPeriods, setArrivalPeriods],
          ] as const).map(([groupName, selectedPeriods, setSelectedPeriods]) => (
            <fieldset key={groupName}>
              <legend className="mb-2 text-sm font-semibold text-ink-primary">{groupName}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {TIME_OF_DAY_OPTIONS.map((period) => (
                  <label
                    key={period.value}
                    className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-surface-border px-3 py-2 text-sm hover:border-cobalt-300 hover:bg-cobalt-50/40 focus-within:ring-2 focus-within:ring-cobalt-500"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPeriods.includes(period.value)}
                      onChange={() => togglePeriod(period.value, setSelectedPeriods)}
                      className="h-4 w-4 accent-cobalt-600"
                    />
                    <span className="flex flex-1 items-center justify-between gap-2">
                      <span className="font-medium text-ink-primary">{period.label}</span>
                      <span className="font-mono text-xs text-ink-muted">{period.range}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="flex flex-col-reverse gap-2 border-t border-surface-border pt-4 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              disabled={activeFilterCount === 0}
            >
              Clear all filters
            </Button>
            <Button type="button" variant="accent" size="sm" onClick={() => setFiltersOpen(false)}>
              Show {filteredTrains.length} {filteredTrains.length === 1 ? 'train' : 'trains'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Train Cards Stack */}
      {filteredTrains.length === 0 ? (
        <div
          role="status"
          className="rounded-2xl border border-surface-border bg-surface-card px-5 py-10 text-center shadow-e1"
        >
          <h3 className="text-lg font-semibold text-ink-primary">No trains match these time filters</h3>
          <p className="mt-2 text-sm text-ink-secondary">
            Adjust the selected departure or arrival times to see more scheduled services.
          </p>
          <Button type="button" variant="secondary" size="sm" className="mt-4" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="space-y-4" role="feed" aria-label="Train routes list">
          {filteredTrains.map((train) => {
          const matchedJourney = activeJourneys.find(
            (j) => j.trainId === train.trainId || (j.trainNumber && j.trainNumber.trim() === train.trainNumber.trim()),
          ) || findJourney(train.trainId, train.trainNumber);

          // All indexed trains support date-wise on-demand operational booking.
          const isTimetableOnly = false;
          const shouldAutoOpen = Boolean(
            autoOpenTrain &&
              (train.trainNumber.trim() === autoOpenTrain.trim() ||
                train.trainId.toString() === autoOpenTrain.trim()),
          );

          return (
            <TrainCard
              key={`${train.trainId}-${train.trainNumber}`}
              train={train}
              travelDate={travelDate}
              journey={matchedJourney}
              isTimetableOnly={isTimetableOnly}
              autoOpen={shouldAutoOpen}
            />
          );
          })}
        </div>
      )}
    </section>
  );
}
