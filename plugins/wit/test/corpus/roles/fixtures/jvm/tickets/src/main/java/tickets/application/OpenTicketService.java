package tickets.application;

import tickets.ddd.Kernel.ApplicationService;
import tickets.domain.TicketRepository;

public class OpenTicketService implements ApplicationService {
    private final TicketRepository tickets;

    public OpenTicketService(TicketRepository tickets) {
        this.tickets = tickets;
    }
}
