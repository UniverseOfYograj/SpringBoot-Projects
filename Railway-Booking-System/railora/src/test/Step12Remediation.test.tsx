import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { AuthProvider } from '@/features/auth/AuthContext';
import { SeatSelectionModal } from '@/features/booking/components/SeatSelectionModal';
import { TrainCard } from '@/features/search/components/TrainCard';
import { TrainList } from '@/features/search/components/TrainList';
import { bookingApi } from '@/features/booking/api';
import type { TrainSearchResponseDTO } from '@/features/search/types';
import type { SeatAvailabilityDTO } from '@/features/booking/types';

vi.mock('@/features/booking/api', () => ({
  bookingApi: {
    getJourneys: vi.fn(),
    getJourneyStops: vi.fn(),
    getJourneySeats: vi.fn(),
    getJourneyClasses: vi.fn(),
    holdSeat: vi.fn(),
    holdSeats: vi.fn(),
    createBooking: vi.fn(),
    payBooking: vi.fn(),
    getSimulatedPaymentSummary: vi.fn(),
    simulatePaymentSuccess: vi.fn(),
    getFareQuote: vi.fn(),
  },
}));

vi.mock('@/features/auth/api', () => ({
  authApi: {
    getCurrentUser: vi.fn(),
    login: vi.fn(),
    refresh: vi.fn(),
    register: vi.fn(),
  },
}));

const mockedBookingApi = vi.mocked(bookingApi);

const mockTrain: TrainSearchResponseDTO = {
  trainId: 101,
  trainNumber: '12001',
  trainName: 'BHOPAL SHATABDI',
  fromStationCode: 'NDLS',
  fromStationName: 'NEW DELHI',
  fromArrivalTime: null,
  fromDepartureTime: '06:00:00',
  fromDayOffset: 0,
  toStationCode: 'BPL',
  toStationName: 'BHOPAL JN',
  toArrivalTime: '14:00:00',
  toDepartureTime: null,
  toDayOffset: 0,
};

describe('RAILORA STEP 12: Release Blocker Remediation Frontend Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Fix 2: Frontend Error Handling in SeatSelectionModal', () => {
    it('displays backend validation message when train does not operate on selected day', async () => {
      const backendError = new AxiosError(
        'Request failed with status code 400',
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          data: {
            message: 'Train 12001 (BHOPAL SHATABDI) is not scheduled to operate on TUESDAY (2026-11-17)',
          },
          status: 400,
          statusText: 'Bad Request',
          headers: {},
          config: {} as InternalAxiosRequestConfig,
        },
      );

      mockedBookingApi.getJourneys.mockRejectedValueOnce(backendError);

      render(
        <MemoryRouter>
          <AuthProvider>
            <SeatSelectionModal
              isOpen={true}
              onClose={vi.fn()}
              train={mockTrain}
              travelDate="2026-11-17"
            />
          </AuthProvider>
        </MemoryRouter>,
      );

      // Verify the backend message is explicitly rendered in the UI
      await waitFor(() => {
        const matches = screen.getAllByText(
          /Train 12001 \(BHOPAL SHATABDI\) is not scheduled to operate on TUESDAY/i,
        );
        expect(matches.length).toBeGreaterThanOrEqual(1);
      });

      expect(screen.getByText(/Booking unavailable for this journey/i)).toBeInTheDocument();
    });

    it('falls back to safe generic error message when error has no response message', async () => {
      mockedBookingApi.getJourneys.mockRejectedValueOnce(new Error('Network connectivity issue'));

      render(
        <MemoryRouter>
          <AuthProvider>
            <SeatSelectionModal
              isOpen={true}
              onClose={vi.fn()}
              train={mockTrain}
              travelDate="2026-11-17"
            />
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => {
        const matches = screen.getAllByText('Network connectivity issue');
        expect(matches.length).toBeGreaterThanOrEqual(1);
      });
    });
  });

  describe('Fix 3: Timetable Disclosure in TrainCard', () => {
    it('shows the direct service label without unsupported verification language', () => {
      render(
        <MemoryRouter>
          <TrainCard train={mockTrain} travelDate="2026-12-01" />
        </MemoryRouter>,
      );

      expect(screen.getAllByText('Direct service').length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText(/Verified Scheduled Timetable/i)).not.toBeInTheDocument();
    });
  });

  describe('Fix 4: Search Results Disclosure in TrainList', () => {
    it('displays accurate disclaimer banners and avoids "Official scheduled timetables"', () => {
      render(
        <MemoryRouter>
          <TrainList
            trains={[mockTrain]}
            isLoading={false}
            isError={false}
            onRetry={vi.fn()}
            hasSearched={true}
            fromCode="NDLS"
            toCode="BPL"
            travelDate="2026-12-01"
          />
        </MemoryRouter>,
      );

      expect(screen.getByText(/Schedules for your selected route and date/i)).toBeInTheDocument();
      expect(screen.queryByText(/Showing official scheduled timetables/i)).not.toBeInTheDocument();

      expect(
        screen.getByText(/Seat availability and bookings are simulated for this demonstration and are not confirmed by IRCTC/i),
      ).toBeInTheDocument();
    });
  });

  describe('Fix 5: Fare Disclosure in SeatSelectionModal', () => {
    it('does not request protected fare details or invent prices for a signed-out traveler', async () => {
      const mockJourney = {
        journeyId: 42,
        trainId: 101,
        trainNumber: '12001',
        trainName: 'BHOPAL SHATABDI',
        fromStationId: 1,
        fromStationCode: 'NDLS',
        fromStationName: 'NEW DELHI',
        toStationId: 2,
        toStationCode: 'BPL',
        toStationName: 'BHOPAL JN',
        journeyDate: '2026-12-01',
        departureTime: '06:00:00',
        arrivalTime: '14:00:00',
        trainRouteId: 10,
        departureAt: '2026-12-01T06:00:00',
        arrivalAt: '2026-12-01T14:00:00',
      };

      const mockStops = [
        {
          journeyStopId: 101,
          stationId: 1,
          stationCode: 'NDLS',
          stationName: 'NEW DELHI',
          stopSequence: 1,
          arrivalAt: null,
          departureAt: '2026-12-01T06:00:00',
          distanceFromOriginKm: 0,
        },
        {
          journeyStopId: 102,
          stationId: 2,
          stationCode: 'BPL',
          stationName: 'BHOPAL JN',
          stopSequence: 2,
          arrivalAt: '2026-12-01T14:00:00',
          departureAt: null,
          distanceFromOriginKm: 700,
        },
      ];

      const mockSeats: SeatAvailabilityDTO[] = [
        {
          inventoryId: 501,
          journeyId: 42,
          coachId: 1,
          seatId: 501,
          seatNumber: 1,
          seatType: 'WINDOW',
          coachNumber: 'C1',
          coachType: 'CC',
          status: 'AVAILABLE' as const,
          holdExpiresAt: null,
          updatedAt: null,
          seatAllocationId: null,
          boardingJourneyStopId: 101,
          alightingJourneyStopId: 102,
        },
      ];

      mockedBookingApi.getJourneys.mockResolvedValueOnce([mockJourney]);
      mockedBookingApi.getJourneyStops.mockResolvedValueOnce(mockStops);
      mockedBookingApi.getJourneySeats.mockResolvedValueOnce(mockSeats);

      render(
        <MemoryRouter>
          <AuthProvider>
            <SeatSelectionModal
              isOpen={true}
              onClose={vi.fn()}
              train={mockTrain}
              travelDate="2026-12-01"
            />
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Sign in to view fare details and continue booking.')).toBeInTheDocument();
      expect(mockedBookingApi.getJourneyClasses).not.toHaveBeenCalled();
      expect(mockedBookingApi.getFareQuote).not.toHaveBeenCalled();
      expect(screen.queryByText(/Demo fare estimate/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/₹\s?\d/)).not.toBeInTheDocument();
    });
  });
});
