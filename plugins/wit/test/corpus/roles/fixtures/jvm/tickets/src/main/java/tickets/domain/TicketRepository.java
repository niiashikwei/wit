package tickets.domain;

import tickets.ddd.Kernel.Repository;

public interface TicketRepository extends Repository<Ticket, TicketId> {
    java.util.List<Ticket> open();
}
