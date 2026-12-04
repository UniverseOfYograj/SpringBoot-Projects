package in.yograj.learnspringboot.railway_booking;

import in.yograj.learnspringboot.railway_booking.dto.TrainSearchResponseDTO;
import in.yograj.learnspringboot.railway_booking.entity.Journey;
import in.yograj.learnspringboot.railway_booking.entity.TrainRoute;
import in.yograj.learnspringboot.railway_booking.entity.TrainStop;
import in.yograj.learnspringboot.railway_booking.repository.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {
        "railway.data-seed.journey.enabled=true",
        "railway.data-seed.admin.enabled=false",
        "railway.seat-hold-reaper.enabled=false"
})
@Transactional
class SeedJourneyReferenceDataTest {

    @Autowired
    private CommandLineRunner seedJourneyReferenceData;

    @Autowired
    private StationRepository stationRepository;

    @Autowired
    private TrainRepository trainRepository;

    @Autowired
    private TrainRouteRepository trainRouteRepository;

    @Autowired
    private TrainStopRepository trainStopRepository;

    @Autowired
    private CoachRepository coachRepository;

    @Autowired
    private SeatRepository seatRepository;

    @Autowired
    private JourneyRepository journeyRepository;

    @Autowired
    private JourneyStopRepository journeyStopRepository;

    @Autowired
    private JourneySeatInventoryRepository journeySeatInventoryRepository;

    @Test
    void seedCreatesTrainRouteStopsAndLinksJourneyIdempotently() throws Exception {
        long stationsAfterFirst = stationRepository.count();
        long trainsAfterFirst = trainRepository.count();
        long routesAfterFirst = trainRouteRepository.count();
        long stopsAfterFirst = trainStopRepository.count();
        long coachesAfterFirst = coachRepository.count();
        long seatsAfterFirst = seatRepository.count();
        long journeysAfterFirst = journeyRepository.count();
        long journeyStopsAfterFirst = journeyStopRepository.count();
        long inventoryAfterFirst = journeySeatInventoryRepository.count();

        var train = trainRepository.findByTrainNumber("12190").orElseThrow();
        List<TrainRoute> routes = trainRouteRepository.findByTrain_TrainIdOrderByRouteName(train.getTrainId());
        assertEquals(1, routes.size());
        TrainRoute route = routes.get(0);
        assertEquals("NDLS - BCT", route.getRouteName());

        List<TrainStop> stops = trainStopRepository.findByTrainRoute_TrainRouteIdOrderByStopSequence(route.getTrainRouteId());
        assertEquals(2, stops.size());
        assertEquals("NDLS", stops.get(0).getStation().getStationCode());
        assertEquals(1, stops.get(0).getStopSequence());
        assertEquals("BCT", stops.get(1).getStation().getStationCode());
        assertEquals(2, stops.get(1).getStopSequence());

        LocalDate expectedDate = LocalDate.now().plusDays(2);
        Journey seededJourney = journeyRepository.findByJourneyDate(expectedDate).stream()
                .filter(j -> j.getTrain().getTrainId().equals(train.getTrainId()))
                .findFirst()
                .orElseThrow();
        assertNotNull(seededJourney.getTrainRoute());
        assertEquals(route.getTrainRouteId(), seededJourney.getTrainRoute().getTrainRouteId());

        List<TrainSearchResponseDTO> searchResults = trainStopRepository.findTrainStopsBetweenStations("NDLS", "BCT");
        assertTrue(searchResults.stream().anyMatch(dto -> "12190".equals(dto.trainNumber())));

        // Re-run seeder to verify idempotency
        seedJourneyReferenceData.run();

        assertEquals(stationsAfterFirst, stationRepository.count());
        assertEquals(trainsAfterFirst, trainRepository.count());
        assertEquals(routesAfterFirst, trainRouteRepository.count());
        assertEquals(stopsAfterFirst, trainStopRepository.count());
        assertEquals(coachesAfterFirst, coachRepository.count());
        assertEquals(seatsAfterFirst, seatRepository.count());
        assertEquals(journeysAfterFirst, journeyRepository.count());
        assertEquals(journeyStopsAfterFirst, journeyStopRepository.count());
        assertEquals(inventoryAfterFirst, journeySeatInventoryRepository.count());
    }

    @Test
    void seedRepairsMissingStopWithoutOverwritingExistingStop() throws Exception {
        var train = trainRepository.findByTrainNumber("12190").orElseThrow();
        TrainRoute route = trainRouteRepository.findByTrain_TrainIdOrderByRouteName(train.getTrainId()).get(0);
        List<TrainStop> stops = trainStopRepository.findByTrainRoute_TrainRouteIdOrderByStopSequence(route.getTrainRouteId());

        // Customize stop 1 and delete stop 2
        TrainStop stop1 = stops.get(0);
        stop1.setDepartureTime(LocalTime.of(21, 15));
        trainStopRepository.save(stop1);
        trainStopRepository.delete(stops.get(1));
        trainStopRepository.flush();

        seedJourneyReferenceData.run();

        List<TrainStop> repairedStops = trainStopRepository.findByTrainRoute_TrainRouteIdOrderByStopSequence(route.getTrainRouteId());
        assertEquals(2, repairedStops.size());
        assertEquals(LocalTime.of(21, 15), repairedStops.get(0).getDepartureTime());
        assertEquals("BCT", repairedStops.get(1).getStation().getStationCode());
        assertEquals(2, repairedStops.get(1).getStopSequence());
    }

    @Test
    void seedLinksUnlinkedJourneyAndPreservesAlreadyLinkedJourney() throws Exception {
        var train = trainRepository.findByTrainNumber("12190").orElseThrow();
        TrainRoute seededRoute = trainRouteRepository.findByTrain_TrainIdOrderByRouteName(train.getTrainId()).get(0);

        // 1. Unlink existing journey and verify it gets linked without duplicating stops/inventory
        Journey existingJourney = journeyRepository.findAll().stream()
                .filter(j -> j.getTrain().getTrainId().equals(train.getTrainId()))
                .findFirst()
                .orElseThrow();
        existingJourney.setTrainRoute(null);
        journeyRepository.saveAndFlush(existingJourney);

        long journeyCountBefore = journeyRepository.count();
        long journeyStopCountBefore = journeyStopRepository.count();
        long inventoryCountBefore = journeySeatInventoryRepository.count();

        seedJourneyReferenceData.run();

        Journey relinked = journeyRepository.findById(existingJourney.getJourneyId()).orElseThrow();
        assertNotNull(relinked.getTrainRoute());
        assertEquals(seededRoute.getTrainRouteId(), relinked.getTrainRoute().getTrainRouteId());
        assertEquals(journeyCountBefore, journeyRepository.count());
        assertEquals(journeyStopCountBefore, journeyStopRepository.count());
        assertEquals(inventoryCountBefore, journeySeatInventoryRepository.count());

        // 2. Link journey to another route and verify seeder does NOT overwrite it
        TrainRoute customRoute = new TrainRoute();
        customRoute.setTrain(train);
        customRoute.setRouteName("NDLS - BCT Custom");
        customRoute = trainRouteRepository.saveAndFlush(customRoute);

        relinked.setTrainRoute(customRoute);
        journeyRepository.saveAndFlush(relinked);

        seedJourneyReferenceData.run();

        Journey preserved = journeyRepository.findById(existingJourney.getJourneyId()).orElseThrow();
        assertEquals(customRoute.getTrainRouteId(), preserved.getTrainRoute().getTrainRouteId());
    }
}
