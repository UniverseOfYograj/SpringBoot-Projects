import { useSearchParams } from 'react-router-dom';
import { Container } from '@/components/layout/Container';
import { TrainSearchForm } from '@/features/search/components/TrainSearchForm';
import { TrainList } from '@/features/search/components/TrainList';
import { useTrainSearch } from '@/features/search/hooks/useTrainSearch';
import { validateStationCode } from '@/features/search/utils';

export default function TrainSearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const fromParam = (searchParams.get('from') || '').trim().toUpperCase();
  const toParam = (searchParams.get('to') || '').trim().toUpperCase();
  const dateParam = (searchParams.get('date') || '').trim();
  const queryParam = (searchParams.get('q') || searchParams.get('query') || '').trim();
  const autoOpenTrain = (searchParams.get('autoOpenTrain') || '').trim();

  const isQueryMode = Boolean(!fromParam && !toParam && queryParam);
  const hasQueryParams = isQueryMode ? Boolean(queryParam) : Boolean(fromParam && toParam);

  const fromError = fromParam ? validateStationCode(fromParam) : null;
  const toError = toParam ? validateStationCode(toParam) : null;
  const isSameStation = Boolean(fromParam && toParam && fromParam === toParam);

  const validationError = isQueryMode
    ? queryParam.length < 2
      ? 'Search query must be at least 2 characters.'
      : null
    : hasQueryParams
      ? isSameStation
        ? 'Origin and destination stations cannot be the same.'
        : fromError
          ? `Invalid origin station code: ${fromError}`
          : toError
            ? `Invalid destination station code: ${toError}`
            : null
      : null;

  const isSearchValid = hasQueryParams && !validationError;

  const {
    data: trains,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useTrainSearch(fromParam, toParam, queryParam, {
    enabled: isSearchValid,
  });

  const handleSearch = (params: { from?: string; to?: string; query?: string; date: string; autoOpenTrain?: string }) => {
    const nextParams: Record<string, string> = {};
    if (params.query) {
      nextParams.q = params.query.trim();
    } else {
      if (params.from) nextParams.from = params.from.trim().toUpperCase();
      if (params.to) nextParams.to = params.to.trim().toUpperCase();
    }
    if (params.date) {
      nextParams.date = params.date;
    }
    if (params.autoOpenTrain) {
      nextParams.autoOpenTrain = params.autoOpenTrain;
    }
    setSearchParams(nextParams);
  };

  const handleSwapAndSearch = () => {
    if (!fromParam || !toParam || fromParam === toParam) return;
    const nextParams: Record<string, string> = {
      from: toParam,
      to: fromParam,
    };
    if (dateParam) {
      nextParams.date = dateParam;
    }
    setSearchParams(nextParams);
  };

  const handleDateChange = (date: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('date', date);
    setSearchParams(nextParams);
  };

  return (
    <Container className="space-y-8 py-8 sm:py-12">
      <header>
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cobalt-600">Plan a journey</p>
        <h1 className="mt-2 font-serif text-3xl text-ink-primary sm:text-4xl">Train search</h1>
        <p className="mt-2 max-w-2xl text-base leading-relaxed text-ink-secondary">
          Search schedules for a route and travel date.
        </p>
      </header>

        {/* ── Search Form Card ── */}
        <section aria-labelledby="search-form-heading">
          <h2 id="search-form-heading" className="sr-only">Train search</h2>
          <TrainSearchForm
            initialFrom={fromParam}
            initialTo={toParam}
            initialQuery={queryParam}
            initialDate={dateParam}
            isLoading={isLoading || isFetching}
            onSearch={handleSearch}
          />
        </section>

        {/* ── Search Results or State View ── */}
        <section aria-labelledby="search-results-heading">
          <h2 id="search-results-heading" className="sr-only">
            Search Results
          </h2>
          <TrainList
            trains={trains}
            isLoading={isLoading}
            isFetching={isFetching}
            isError={isError}
            error={error}
            onRetry={() => {
              void refetch();
            }}
            hasSearched={hasQueryParams}
            validationError={validationError}
            fromCode={fromParam}
            toCode={toParam}
            searchQuery={queryParam}
            travelDate={dateParam}
            onDateChange={handleDateChange}
            onSwapAndSearch={handleSwapAndSearch}
            autoOpenTrain={autoOpenTrain}
          />
        </section>

    </Container>
  );
}
