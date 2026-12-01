package in.yograj.learnspringboot.railway_booking.dto;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

public record PublicPnrResponseDTO(
        String pnr,
        String trainNumber,
        String trainName,
        String fromStationCode,
        String fromStationName,
        String toStationCode,
            String toStationName,
            LocalDate journeyDate,
            LocalTime departureTime,
            LocalTime arrivalTime,
            String bookingStatus,
            List<PublicPassengerDTO> passengers
) {
    public record PublicPassengerDTO(
            int passengerNumber,
            String maskedName,
            String coachNumber,
            Integer seatNumber,
            String seatType,
            String bookingStatus
    ) {}
}
