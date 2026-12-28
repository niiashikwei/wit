package petclinic.visit;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class JdbcVisitRepository {
    private final JdbcTemplate jdbc;

    public JdbcVisitRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }
}
