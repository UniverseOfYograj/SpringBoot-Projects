package in.yograj.learnspringboot.railway_booking.controller;

import in.yograj.learnspringboot.railway_booking.entity.Station;
import in.yograj.learnspringboot.railway_booking.repository.StationRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/stations")
public class StationController {

    private final StationRepository stationRepository;

    public StationController(StationRepository stationRepository) {
        this.stationRepository = stationRepository;
    }

    public record StationSuggestionDTO(String code, String name, String city, String state) {
        public static StationSuggestionDTO from(Station s) {
            return new StationSuggestionDTO(
                    s.getStationCode(),
                    s.getStationName(),
                    s.getCity(),
                    s.getState()
            );
        }
    }

    @GetMapping("/search")
    public ResponseEntity<List<StationSuggestionDTO>> searchStations(
            @RequestParam(name = "q", defaultValue = "") String query,
            @RequestParam(name = "limit", defaultValue = "8") int limit
    ) {
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            return ResponseEntity.ok(List.of());
        }
        int safeLimit = Math.max(1, Math.min(limit, 20));
        List<StationSuggestionDTO> results = stationRepository
                .searchStations(trimmed, PageRequest.of(0, safeLimit))
                .stream()
                .map(StationSuggestionDTO::from)
                .toList();
        return ResponseEntity.ok(results);
    }
}
