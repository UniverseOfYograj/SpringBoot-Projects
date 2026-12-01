import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, type AxiosResponse } from 'axios';
import { TrainSearchForm } from '@/features/search/components/TrainSearchForm';
import { TrainCard } from '@/features/search/components/TrainCard';
import { TrainList } from '@/features/search/components/TrainList';
import TrainSearchPage from '@/pages/TrainSearchPage';
import { useTrainSearch } from '@/features/search/hooks/useTrainSearch';
import {
  validateStationCode,
  validateTravelDate,
  calculateDuration,
  formatTimeString,
  formatTravelDate,
  getTimeOfDay,
  shiftTravelDate,
} from '@/features/search/utils';
import type { TrainSearchResponseDTO } from '@/features/search/types';
import * as api from '@/features/search/api';

// Realistic fixture strictly matching Spring Boot TrainSearchResponseDTO
const MOCK_TRAINS: TrainSearchResponseDTO[] = [
  {
    trainId: 101,
    trainNumber: '12301',
    trainName: 'HOWRAH RAJDHANI',
    fromStationCode: 'HWH',
    fromStationName: 'HOWRAH JN',
    fromArrivalTime: '16:50:00',
    fromDepartureTime: '16:55:00',
    fromDayOffset: 0,
    toStationCode: 'NDLS',
    toStationName: 'NEW DELHI',
    toArrivalTime: '10:05:00',
    toDepartureTime: '10:05:00',
    toDayOffset: 1,
  },
  {
    trainId: 102,
    trainNumber: '12305',
    trainName: 'KOLKATA RAJDHANI',
    fromStationCode: 'HWH',
    fromStationName: 'HOWRAH JN',
    fromArrivalTime: '14:00:00',
    fromDepartureTime: '14:05:00',
    fromDayOffset: 0,
    toStationCode: 'NDLS',
    toStationName: 'NEW DELHI',
    toArrivalTime: '08:35:00',
    toDepartureTime: '08:35:00',
    toDayOffset: 1,
  },
];

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 0,
      },
    },
  });
}

describe('Train Search — Utility Functions', () => {
  describe('validateStationCode', () => {
    it('returns error when station code is empty', () => {
      expect(validateStationCode('')).toBe('Station code is required');
      expect(validateStationCode('   ')).toBe('Station code is required');
    });

    it('returns error when station code is too short', () => {
      expect(validateStationCode('A')).toBe('Station code must be at least 2 characters');
    });

    it('returns error when station code exceeds 30 characters', () => {
      expect(validateStationCode('A'.repeat(31))).toBe('Station code cannot exceed 30 characters');
      expect(validateStationCode('STN'.repeat(11))).toBe('Station code cannot exceed 30 characters');
    });

    it('returns error when station code contains non-alphanumeric or special characters', () => {
      expect(validateStationCode('H-W')).toBe('Station code must contain letters and numbers only');
      expect(validateStationCode('ND@')).toBe('Station code must contain letters and numbers only');
      expect(validateStationCode('STN 123')).toBe('Station code must contain letters and numbers only');
      expect(validateStationCode('ND!LS')).toBe('Station code must contain letters and numbers only');
    });

    it('returns null for valid station codes', () => {
      expect(validateStationCode('NDLS')).toBeNull();
      expect(validateStationCode('BCT')).toBeNull();
      expect(validateStationCode('HWH')).toBeNull();
      expect(validateStationCode('CSMT')).toBeNull();
      expect(validateStationCode('STN70094')).toBeNull();
      expect(validateStationCode('STN92133')).toBeNull();
      expect(validateStationCode('bct')).toBeNull(); // case normalization
      expect(validateStationCode('stn70094')).toBeNull(); // case normalization
      expect(validateStationCode('stn92133')).toBeNull(); // case normalization
      expect(validateStationCode('   NDLS   ')).toBeNull(); // trimming
      expect(validateStationCode('A'.repeat(30))).toBeNull(); // boundary 30 chars
    });
  });

  describe('validateTravelDate', () => {
    it('returns null when travel date is empty or whitespace', () => {
      expect(validateTravelDate('')).toBeNull();
      expect(validateTravelDate('   ')).toBeNull();
    });

    it('returns error when date format is not YYYY-MM-DD', () => {
      expect(validateTravelDate('2026/12/31')).toBe('Travel date must be in YYYY-MM-DD format');
      expect(validateTravelDate('12-31-2026')).toBe('Travel date must be in YYYY-MM-DD format');
      expect(validateTravelDate('not-a-date')).toBe('Travel date must be in YYYY-MM-DD format');
    });

    it('returns error when travel date is in the past', () => {
      expect(validateTravelDate('2020-01-01')).toBe('Travel date cannot be in the past');
    });

    it('returns null for today and future dates', () => {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;

      expect(validateTravelDate(todayStr)).toBeNull();
      const latestDate = new Date();
      latestDate.setDate(latestDate.getDate() + 60);
      const latestDateString = `${latestDate.getFullYear()}-${String(latestDate.getMonth() + 1).padStart(2, '0')}-${String(latestDate.getDate()).padStart(2, '0')}`;
      expect(validateTravelDate(latestDateString)).toBeNull();
      latestDate.setDate(latestDate.getDate() + 1);
      const outOfRangeDate = `${latestDate.getFullYear()}-${String(latestDate.getMonth() + 1).padStart(2, '0')}-${String(latestDate.getDate()).padStart(2, '0')}`;
      expect(validateTravelDate(outOfRangeDate)).toBe('Travel date must be within the next 60 days');
      expect(validateTravelDate('2026-02-31')).toBe('Invalid travel date');
    });
  });

  describe('calculateDuration', () => {
    it('calculates duration within the same day', () => {
      const duration = calculateDuration('10:00:00', '14:30:00', 0, 0);
      expect(duration).toBe('4h 30m');
    });

    it('calculates overnight duration with day offset', () => {
      const duration = calculateDuration('16:55:00', '10:05:00', 0, 1);
      expect(duration).toBe('17h 10m');
    });

    it('handles exact hour duration without minutes', () => {
      const duration = calculateDuration('08:00:00', '11:00:00', 0, 0);
      expect(duration).toBe('3h');
    });

    it('returns fallback for missing or invalid times', () => {
      expect(calculateDuration(null, '10:00:00')).toBe('--');
      expect(calculateDuration('10:00:00', null)).toBe('--');
      expect(calculateDuration('invalid', '10:00:00')).toBe('--');
    });
  });

  describe('formatTimeString', () => {
    it('trims seconds from HH:mm:ss format', () => {
      expect(formatTimeString('16:55:00')).toBe('16:55');
      expect(formatTimeString('08:05:30')).toBe('08:05');
    });

    it('handles null or undefined gracefully', () => {
      expect(formatTimeString(null)).toBe('--:--');
      expect(formatTimeString(undefined)).toBe('--:--');
    });
  });

  describe('time filters and date navigation', () => {
    it('classifies timetable times and rejects malformed values', () => {
      expect(getTimeOfDay('05:59:00')).toBe('early-morning');
      expect(getTimeOfDay('06:00')).toBe('morning');
      expect(getTimeOfDay('16:59')).toBe('afternoon');
      expect(getTimeOfDay('17:00:00')).toBe('evening');
      expect(getTimeOfDay('24:00')).toBeNull();
      expect(getTimeOfDay(null)).toBeNull();
    });

    it('shifts local travel dates within the existing booking window', () => {
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

      expect(shiftTravelDate(todayKey, -1)).toBeNull();
      expect(shiftTravelDate(todayKey, 1)).toBe(tomorrowKey);
      expect(shiftTravelDate('invalid', 1)).toBeNull();
      expect(formatTravelDate(tomorrowKey)).toContain(tomorrow.getFullYear().toString());
    });
  });
});

describe('TrainSearchForm Component', () => {
  it('renders input fields with accessible labels and placeholders', () => {
    render(
      <TrainSearchForm onSearch={vi.fn()} />
    );

    expect(screen.getByLabelText(/^From/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^To/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Travel Date/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Search Trains/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Swap origin and destination/i })).toBeInTheDocument();
  });

  it('validates required origin and destination on submit', async () => {
    const handleSearch = vi.fn();
    render(<TrainSearchForm onSearch={handleSearch} />);

    const submitBtn = screen.getByRole('button', { name: /Search Trains/i });
    fireEvent.click(submitBtn);

    expect(handleSearch).not.toHaveBeenCalled();
    const errors = screen.getAllByText(/Station code is required/i);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects identical origin and destination station codes', async () => {
    const handleSearch = vi.fn();
    render(<TrainSearchForm onSearch={handleSearch} />);

    const fromInput = screen.getByRole('combobox', { name: 'From' });
    const toInput = screen.getByRole('combobox', { name: 'To' });

    fireEvent.change(fromInput, { target: { value: 'NDLS' } });
    fireEvent.change(toInput, { target: { value: 'NDLS' } });

    const submitBtn = screen.getByRole('button', { name: /Search Trains/i });
    fireEvent.click(submitBtn);

    expect(handleSearch).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Origin and destination stations cannot be the same/i)
    ).toBeInTheDocument();
  });

  it('swaps origin and destination when clicking the swap button', async () => {
    const user = userEvent.setup();
    render(<TrainSearchForm initialFrom="HWH" initialTo="NDLS" onSearch={vi.fn()} />);

    const fromInput = screen.getByLabelText(/^From/i) as HTMLInputElement;
    const toInput = screen.getByLabelText(/^To/i) as HTMLInputElement;

    expect(fromInput.value).toBe('Howrah Jn · HWH');
    expect(toInput.value).toBe('New Delhi · NDLS');

    const swapBtn = screen.getByRole('button', { name: /Swap origin and destination/i });
    await user.click(swapBtn);

    expect(fromInput.value).toBe('New Delhi · NDLS');
    expect(toInput.value).toBe('Howrah Jn · HWH');
  });

  it('selects a popular route pill and submits search', async () => {
    const handleSearch = vi.fn();
    render(<TrainSearchForm onSearch={handleSearch} />);

    fireEvent.focus(screen.getByRole('combobox', { name: 'From' }));
    fireEvent.click(screen.getByRole('option', { name: /Howrah → New Delhi/i }));

    expect(handleSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'HWH',
        to: 'NDLS',
      })
    );
  });

  it('rejects past travel date and prevents search submission', async () => {
    const user = userEvent.setup();
    const handleSearch = vi.fn();
    render(
      <TrainSearchForm
        initialFrom="HWH"
        initialTo="NDLS"
        initialDate="2020-01-01"
        onSearch={handleSearch}
      />,
    );

    const submitBtn = screen.getByRole('button', { name: /Search Trains/i });
    await user.click(submitBtn);

    expect(handleSearch).not.toHaveBeenCalled();
    expect(screen.getByText(/Travel date cannot be in the past/i)).toBeInTheDocument();
  });

  it('switches to direct train query mode and submits search by train number or name', async () => {
    const user = userEvent.setup();
    const handleSearch = vi.fn();
    render(<TrainSearchForm onSearch={handleSearch} />);

    // Click "Train Number or Name" tab
    const queryModeBtn = screen.getByRole('button', { name: /Train name or number/i });
    await user.click(queryModeBtn);

    // Enter train query
    const queryInput = screen.getByLabelText(/Train name or number/i);
    await user.type(queryInput, '12301');

    const submitBtn = screen.getByRole('button', { name: /Search Trains/i });
    await user.click(submitBtn);

    expect(handleSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        query: '12301',
      })
    );
  });

  it('validates minimum 2 characters when submitting direct train query', async () => {
    const user = userEvent.setup();
    const handleSearch = vi.fn();
    render(<TrainSearchForm onSearch={handleSearch} />);

    // Switch to query mode
    await user.click(screen.getByRole('button', { name: /Train name or number/i }));

    const queryInput = screen.getByLabelText(/Train name or number/i);
    await user.type(queryInput, '1');

    const submitBtn = screen.getByRole('button', { name: /Search Trains/i });
    await user.click(submitBtn);

    expect(handleSearch).not.toHaveBeenCalled();
    expect(screen.getByText(/Enter at least 2 characters/i)).toBeInTheDocument();
  });
});

describe('TrainCard Component', () => {
  it('renders complete train details matching the verified schema', () => {
    render(<TrainCard train={MOCK_TRAINS[0]} travelDate="2026-11-01" />);

    // Train Identity
    expect(screen.getByText('12301')).toBeInTheDocument();
    expect(screen.getByText('HOWRAH RAJDHANI')).toBeInTheDocument();

    // Stations & Times
    expect(screen.getByText('HWH')).toBeInTheDocument();
    expect(screen.getByText('HOWRAH JN')).toBeInTheDocument();
    expect(screen.getByText('16:55')).toBeInTheDocument();

    expect(screen.getByText('NDLS')).toBeInTheDocument();
    expect(screen.getByText('NEW DELHI')).toBeInTheDocument();
    expect(screen.getByText('10:05')).toBeInTheDocument();

    // Duration & Day Offset
    expect(screen.getByText('17h 10m')).toBeInTheDocument();
    expect(screen.getByText('+1 Day')).toBeInTheDocument();

    // Travel Date context
    expect(screen.getByText(/Journey date: 2026-11-01/i)).toBeInTheDocument();

    // Stage 5 seat selection button is active and enabled
    expect(screen.getByRole('button', { name: /Book Seats|Select seats/i })).toBeEnabled();
  });
});

describe('TrainList Component', () => {
  it('renders guidance view before user has searched', () => {
    render(
      <TrainList
        isLoading={false}
        isError={false}
        hasSearched={false}
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByText(/Ready to explore train schedules/i)).toBeInTheDocument();
    expect(screen.getByText(/Choose your origin, destination and travel date/i)).toBeInTheDocument();
  });

  it('renders loading skeletons and live region when loading', () => {
    render(
      <TrainList
        isLoading={true}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        onRetry={vi.fn()}
      />
    );

    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(/Searching scheduled trains between/i)).toBeInTheDocument();
  });

  it('renders error alert with retry button when error occurs', async () => {
    const handleRetry = vi.fn();
    const testError = new Error('Network timeout connecting to port 8080');

    render(
      <TrainList
        isLoading={false}
        isError={true}
        error={testError}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        onRetry={handleRetry}
      />
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Train Search Unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Network timeout connecting to port 8080/i)).toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: /Retry Search/i });
    fireEvent.click(retryBtn);
    expect(handleRetry).toHaveBeenCalledTimes(1);
  });

  it('renders empty results message when trains array is empty', () => {
    render(
      <TrainList
        trains={[]}
        isLoading={false}
        isError={false}
        hasSearched={true}
        fromCode="ABC"
        toCode="XYZ"
        onRetry={vi.fn()}
        onSwapAndSearch={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: /No direct trains found/i })).toBeInTheDocument();
    expect(screen.getByText(/There are no scheduled direct routes from/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Search reverse route \(XYZ → ABC\)/i })).toBeInTheDocument();
  });

  it('renders train list when results are provided', () => {
    render(
      <TrainList
        trains={MOCK_TRAINS}
        isLoading={false}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Found 2 direct trains from HWH to NDLS/i)).toBeInTheDocument();
    expect(screen.getByText('HOWRAH RAJDHANI')).toBeInTheDocument();
    expect(screen.getByText('KOLKATA RAJDHANI')).toBeInTheDocument();
  });

  it('filters only by timetable departure and arrival time and can clear filters', () => {
    render(
      <TrainList
        trains={[MOCK_TRAINS[0], { ...MOCK_TRAINS[1], fromDepartureTime: '11:05:00' }]}
        isLoading={false}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        onRetry={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const departureGroup = screen.getByRole('group', { name: 'Departure time' });
    fireEvent.click(within(departureGroup).getByLabelText(/Afternoon/));

    expect(screen.getByText('HOWRAH RAJDHANI')).toBeInTheDocument();
    expect(screen.queryByText('KOLKATA RAJDHANI')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('KOLKATA RAJDHANI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  });

  it('shows the selected date and navigates to the next valid day', () => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    const travelDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const onDateChange = vi.fn();

    render(
      <TrainList
        trains={MOCK_TRAINS}
        isLoading={false}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        travelDate={travelDate}
        onDateChange={onDateChange}
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByText(formatTravelDate(travelDate))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(onDateChange).toHaveBeenCalledWith(shiftTravelDate(travelDate, 1));
  });

  it('renders validation error alert instead of false empty state when validationError is passed', () => {
    render(
      <TrainList
        trains={[]}
        isLoading={false}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="HWH"
        validationError="Origin and destination stations cannot be the same."
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Invalid Search Parameters/i)).toBeInTheDocument();
    expect(screen.getByText(/Origin and destination stations cannot be the same\./i)).toBeInTheDocument();
    expect(screen.queryByText(/No direct trains found/i)).not.toBeInTheDocument();
  });

  it('renders background refresh indicator when isFetching is true', () => {
    render(
      <TrainList
        trains={MOCK_TRAINS}
        isLoading={false}
        isFetching={true}
        isError={false}
        hasSearched={true}
        fromCode="HWH"
        toCode="NDLS"
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByText(/Updating schedules…/i)).toBeInTheDocument();
  });
});

describe('TrainSearchPage Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reads URL query params, calls search API, and displays results', async () => {
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockResolvedValue(MOCK_TRAINS);

    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/search?from=HWH&to=NDLS']}>
          <TrainSearchPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Initial check: API was invoked with params from URL
    expect(searchTrainsSpy).toHaveBeenCalledWith('HWH', 'NDLS', expect.anything());

    // Wait for results to render
    await waitFor(() => {
      expect(screen.getByText('HOWRAH RAJDHANI')).toBeInTheDocument();
    });

    expect(screen.getByText('12301')).toBeInTheDocument();
    expect(screen.getByLabelText(/Found 2 direct trains from HWH to NDLS/i)).toBeInTheDocument();
  });

  it('displays invalid search alert when URL contains identical origin and destination', async () => {
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains');
    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/search?from=HWH&to=HWH']}>
          <TrainSearchPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Should not invoke search API
    expect(searchTrainsSpy).not.toHaveBeenCalled();

    // Should show the validation alert, NOT "No direct trains found"
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Invalid Search Parameters/i)).toBeInTheDocument();
    expect(screen.getByText(/Origin and destination stations cannot be the same\./i)).toBeInTheDocument();
    expect(screen.queryByText(/No direct trains found/i)).not.toBeInTheDocument();
  });

  it('displays invalid search alert when URL contains invalid station code syntax', async () => {
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains');
    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/search?from=H-W&to=NDLS']}>
          <TrainSearchPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(searchTrainsSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Invalid Search Parameters/i)).toBeInTheDocument();
    expect(screen.getByText(/Invalid origin station code/i)).toBeInTheDocument();
    expect(screen.queryByText(/No direct trains found/i)).not.toBeInTheDocument();
  });
  it('accepts alphanumeric station codes (e.g. STN70094 -> STN92133) and triggers search', async () => {
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockResolvedValue([]);
    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/search?from=STN70094&to=STN92133']}>
          <TrainSearchPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(searchTrainsSpy).toHaveBeenCalledWith('STN70094', 'STN92133', expect.any(AbortSignal));
  });
});

describe('useTrainSearch hook — timeout retry suppression', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function createHookQueryClient() {
    return new QueryClient({
      defaultOptions: {
        queries: {
          retryDelay: 0,
          staleTime: 0,
        },
      },
    });
  }

  it('does NOT retry when search fails with Axios timeout (ECONNABORTED)', async () => {
    const timeoutError = new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED');
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockRejectedValue(timeoutError);

    const queryClient = createHookQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useTrainSearch('HWH', 'NDLS'), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // Initial attempt only — zero duplicate retry attempts
    expect(searchTrainsSpy).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(timeoutError);
  });

  it('does NOT retry when error message contains timeout', async () => {
    const timeoutError = new Error('Connection timeout of 15000ms exceeded');
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockRejectedValue(timeoutError);

    const queryClient = createHookQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useTrainSearch('STA', 'KTE'), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(searchTrainsSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves retry (retries 1 time) for 500 server errors', async () => {
    const serverError = new AxiosError(
      'Internal Server Error',
      'ERR_BAD_RESPONSE',
      undefined,
      undefined,
      { status: 500, statusText: 'Internal Server Error' } as unknown as AxiosResponse,
    );
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockRejectedValue(serverError);

    const queryClient = createHookQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useTrainSearch('HWH', 'NDLS'), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    // 1 initial call + 1 retry = 2 calls
    expect(searchTrainsSpy).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry for 4xx client errors', async () => {
    const badRequestError = new AxiosError(
      'Bad Request',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      { status: 400, statusText: 'Bad Request' } as unknown as AxiosResponse,
    );
    const searchTrainsSpy = vi.spyOn(api, 'searchTrains').mockRejectedValue(badRequestError);

    const queryClient = createHookQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useTrainSearch('HWH', 'NDLS'), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(searchTrainsSpy).toHaveBeenCalledTimes(1);
  });
});
