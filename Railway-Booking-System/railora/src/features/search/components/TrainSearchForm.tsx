import { useEffect, useState } from 'react';
import { ArrowLeftRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { DatePicker } from './DatePicker';
import { StationCombobox, type RouteSuggestion } from './StationCombobox';
import {
  POPULAR_ROUTES,
  POPULAR_STATIONS,
  validateStationCode,
  validateTravelDate,
} from '../utils';

const RECENT_ROUTES_KEY = 'railora-recent-routes';
const SEARCH_MODES = [
  { value: 'station', label: 'Stations' },
  { value: 'query', label: 'Train name or number' },
] as const;

function todayString() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function readRecentRoutes(): RouteSuggestion[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(RECENT_ROUTES_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((route): route is RouteSuggestion =>
      typeof route === 'object'
      && route !== null
      && 'from' in route
      && typeof route.from === 'string'
      && 'to' in route
      && typeof route.to === 'string'
      && 'label' in route
      && typeof route.label === 'string',
    ).slice(0, 3).map((route) => ({ ...route, kind: 'recent' }));
  } catch (error) {
    console.warn('Could not read recent Railora searches from local storage.', error);
    return [];
  }
}

function routeLabel(fromCode: string, toCode: string) {
  const from = POPULAR_STATIONS.find((station) => station.code === fromCode);
  const to = POPULAR_STATIONS.find((station) => station.code === toCode);
  return `${from?.name ?? fromCode} → ${to?.name ?? toCode}`;
}

export interface TrainSearchFormProps {
  initialFrom?: string;
  initialTo?: string;
  initialDate?: string;
  initialQuery?: string;
  isLoading?: boolean;
  compact?: boolean;
  onSearch: (params: { from?: string; to?: string; query?: string; date: string }) => void;
}

export function TrainSearchForm({
  initialFrom = '',
  initialTo = '',
  initialDate = '',
  initialQuery = '',
  isLoading = false,
  compact = false,
  onSearch,
}: TrainSearchFormProps) {
  const [searchMode, setSearchMode] = useState<'station' | 'query'>(
    initialQuery && !initialFrom && !initialTo ? 'query' : 'station',
  );
  const [from, setFrom] = useState(initialFrom.toUpperCase());
  const [to, setTo] = useState(initialTo.toUpperCase());
  const [query, setQuery] = useState(initialQuery);
  const [date, setDate] = useState(initialDate || todayString());
  const [recentRoutes, setRecentRoutes] = useState(readRecentRoutes);
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => setFrom(initialFrom.toUpperCase()), [initialFrom]);
  useEffect(() => setTo(initialTo.toUpperCase()), [initialTo]);
  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setSearchMode('query');
    }
  }, [initialQuery]);
  useEffect(() => {
    if (initialDate) setDate(initialDate);
  }, [initialDate]);

  const routeSuggestions: RouteSuggestion[] = [
    ...recentRoutes,
    ...POPULAR_ROUTES.map((route) => ({ ...route, kind: 'popular' as const })),
  ];

  function rememberRoute(routeFrom: string, routeTo: string) {
    const next = [
      { from: routeFrom, to: routeTo, label: routeLabel(routeFrom, routeTo), kind: 'recent' as const },
      ...recentRoutes.filter((route) => route.from !== routeFrom || route.to !== routeTo),
    ].slice(0, 3);
    setRecentRoutes(next);
    try {
      window.localStorage.setItem(RECENT_ROUTES_KEY, JSON.stringify(next));
    } catch (error) {
      console.warn('Could not save this Railora search to local storage.', error);
    }
  }

  function handleSelectRoute(routeFrom: string, routeTo: string) {
    setSearchMode('station');
    setFrom(routeFrom);
    setTo(routeTo);
    setFromError(null);
    setToError(null);
    setGeneralError(null);
    const dateValidationError = validateTravelDate(date);
    setDateError(dateValidationError);
    if (dateValidationError) return;
    rememberRoute(routeFrom, routeTo);
    onSearch({ from: routeFrom, to: routeTo, date });
  }

  function handleSwap() {
    setFrom(to);
    setTo(from);
    setFromError(null);
    setToError(null);
    setGeneralError(null);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const dateValidationError = validateTravelDate(date);
    setDateError(dateValidationError);

    if (searchMode === 'query') {
      const normalizedQuery = query.trim();
      if (!normalizedQuery || normalizedQuery.length < 2) {
        setQueryError('Enter at least 2 characters of a train name or number.');
        return;
      }
      if (dateValidationError) return;
      setQueryError(null);
      onSearch({ query: normalizedQuery, date });
      return;
    }

    const normalizedFrom = from.trim().toUpperCase();
    const normalizedTo = to.trim().toUpperCase();
    const originError = validateStationCode(normalizedFrom);
    const destinationError = validateStationCode(normalizedTo);
    setFromError(originError);
    setToError(destinationError);

    if (originError || destinationError || dateValidationError) {
      setGeneralError(null);
      return;
    }
    if (normalizedFrom === normalizedTo) {
      setGeneralError('Origin and destination stations cannot be the same.');
      return;
    }

    setGeneralError(null);
    rememberRoute(normalizedFrom, normalizedTo);
    onSearch({ from: normalizedFrom, to: normalizedTo, date });
  }

  return (
    <div className={compact ? 'w-full' : 'w-full rounded-card border border-surface-border bg-surface-card p-5 shadow-e1 sm:p-6'}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink-primary">Find a train</h2>
        <SegmentedControl
          ariaLabel="Search by"
          value={searchMode}
          options={SEARCH_MODES}
          onChange={setSearchMode}
          className="max-w-full"
        />
      </div>

      <form onSubmit={handleSubmit} noValidate>
        {searchMode === 'station' ? (
          <div className={compact
            ? 'grid grid-cols-1 items-end gap-2'
            : 'grid grid-cols-1 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)_minmax(180px,.85fr)]'}
          >
            <StationCombobox
              id="search-from-station"
              label="From"
              value={from}
              stations={POPULAR_STATIONS}
              routes={routeSuggestions}
              onChange={(value) => {
                setFrom(value);
                if (fromError) setFromError(null);
                setGeneralError(null);
              }}
              onSelectRoute={handleSelectRoute}
              error={fromError || undefined}
            />

            <div className={`flex items-center justify-center ${compact ? '' : 'lg:pb-0.5'}`}>
              <button
                type="button"
                onClick={handleSwap}
                aria-label="Swap origin and destination"
                title="Swap stations"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-surface-border bg-surface-card text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-cobalt-500"
              >
                <ArrowLeftRight size={18} aria-hidden="true" />
              </button>
            </div>

            <StationCombobox
              id="search-to-station"
              label="To"
              value={to}
              stations={POPULAR_STATIONS}
              routes={routeSuggestions}
              onChange={(value) => {
                setTo(value);
                if (toError) setToError(null);
                setGeneralError(null);
              }}
              onSelectRoute={handleSelectRoute}
              error={toError || undefined}
            />

            <DatePicker
              id="search-travel-date"
              value={date}
              onChange={(value) => {
                setDate(value);
                setDateError(null);
              }}
              error={dateError || undefined}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-[minmax(0,1fr)_minmax(190px,.65fr)]">
            <Input
              id="search-train-query"
              label="Train name or number"
              placeholder="e.g. 12301 or Rajdhani"
              value={query}
              maxLength={60}
              onChange={(event) => {
                setQuery(event.target.value);
                if (queryError) setQueryError(null);
                setGeneralError(null);
              }}
              error={queryError || undefined}
              required
            />
            <DatePicker
              id="search-travel-date"
              value={date}
              onChange={(value) => {
                setDate(value);
                setDateError(null);
              }}
              error={dateError || undefined}
            />
          </div>
        )}

        {generalError && (
          <p role="alert" className="mt-4 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger-text">
            {generalError}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-3 border-t border-surface-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-md text-sm leading-relaxed text-ink-muted">
            {compact
              ? 'Demo service. Seat availability and bookings are simulated.'
              : 'Compare scheduled services for your chosen route and date.'}
          </p>
          <Button
            type="submit"
            variant="primary"
            size={compact ? 'md' : 'lg'}
            isLoading={isLoading}
            leftIcon={<Search size={18} />}
            fullWidth
            className="sm:w-auto"
          >
            Search trains
          </Button>
        </div>
      </form>
    </div>
  );
}
