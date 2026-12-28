package tickets.application;

import tickets.ddd.Kernel.QueryHandler;
import tickets.domain.Ticket;
import tickets.domain.TicketId;

public class TicketByIdHandler implements QueryHandler<TicketId, Ticket> {
    @Override
    public Ticket handle(TicketId id) {
        return null;
    }
}
