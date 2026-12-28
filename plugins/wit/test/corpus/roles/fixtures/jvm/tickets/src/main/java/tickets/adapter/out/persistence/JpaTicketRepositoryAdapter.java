package tickets.adapter.out.persistence;

import java.util.List;
import java.util.Optional;

import org.springframework.stereotype.Component;
import tickets.domain.Ticket;
import tickets.domain.TicketId;
import tickets.domain.TicketRepository;

@Component
public class JpaTicketRepositoryAdapter implements TicketRepository {
    private final SpringDataTicketRepository rows;

    JpaTicketRepositoryAdapter(SpringDataTicketRepository rows) {
        this.rows = rows;
    }

    public Optional<Ticket> byId(TicketId id) {
        return Optional.empty();
    }

    public List<Ticket> open() {
        return List.of();
    }
}
