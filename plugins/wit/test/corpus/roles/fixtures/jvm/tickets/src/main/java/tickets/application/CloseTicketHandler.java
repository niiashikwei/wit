package tickets.application;

import tickets.ddd.Kernel.Command;
import tickets.ddd.Kernel.CommandHandler;
import tickets.domain.TicketId;

public class CloseTicketHandler implements CommandHandler<CloseTicketHandler.CloseTicket> {
    public record CloseTicket(TicketId id) implements Command {}

    @Override
    public void handle(CloseTicket command) {}
}
