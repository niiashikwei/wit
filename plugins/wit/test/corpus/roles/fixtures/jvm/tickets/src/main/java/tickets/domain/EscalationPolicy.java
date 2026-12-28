package tickets.domain;

import tickets.ddd.Kernel.DomainService;

public class EscalationPolicy implements DomainService {
    public boolean escalate(Ticket ticket) {
        return false;
    }
}
