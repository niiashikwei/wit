package petclinic.system;

@org.hibernate.annotations.Immutable
@jakarta.persistence.Entity
public class AuditLog {
    private String message;
}

@org.springframework.stereotype.Component
class OrderNumberGenerator {
    long next() {
        return 1;
    }
}
