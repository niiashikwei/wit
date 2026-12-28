package tickets.domain;

import tickets.ddd.Kernel.AggregateRoot;

public class Ticket extends AggregateRoot<TicketId> {
    private String title;
    private Priority priority;
}
