package tickets.domain;

import java.util.UUID;
import tickets.ddd.Kernel.ValueObject;

public record TicketId(UUID value) implements ValueObject {}
