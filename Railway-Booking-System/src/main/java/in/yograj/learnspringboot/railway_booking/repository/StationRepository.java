package in.yograj.learnspringboot.railway_booking.repository;

import in.yograj.learnspringboot.railway_booking.entity.Station;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface StationRepository extends JpaRepository<Station, Long> {
    Optional<Station> findByStationCode(String stationCode);

    @Query("""
            SELECT s FROM Station s
            WHERE UPPER(s.stationCode) LIKE UPPER(CONCAT(:q, '%'))
               OR LOWER(s.stationName) LIKE LOWER(CONCAT('%', :q, '%'))
               OR LOWER(COALESCE(s.city, '')) LIKE LOWER(CONCAT('%', :q, '%'))
               OR LOWER(COALESCE(s.state, '')) LIKE LOWER(CONCAT('%', :q, '%'))
            ORDER BY
              CASE WHEN UPPER(s.stationCode) = UPPER(:q) THEN 0
                   WHEN UPPER(s.stationCode) LIKE UPPER(CONCAT(:q, '%')) THEN 1
                   WHEN LOWER(s.stationName) LIKE LOWER(CONCAT(:q, '%')) THEN 2
                   ELSE 3 END,
              s.stationName ASC
            """)
    List<Station> searchStations(@Param("q") String query, Pageable pageable);
}
