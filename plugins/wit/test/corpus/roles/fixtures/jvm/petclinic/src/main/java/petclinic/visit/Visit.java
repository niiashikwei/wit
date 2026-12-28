package petclinic.visit;

import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;

@Entity
public class Visit {
    private String description;
}

@Embeddable
class VisitSlot {
    private java.time.LocalTime start;
}
