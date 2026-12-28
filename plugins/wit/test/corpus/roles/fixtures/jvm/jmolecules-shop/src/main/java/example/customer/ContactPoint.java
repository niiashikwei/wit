package example.customer;

import java.util.UUID;

import org.jmolecules.ddd.types.Entity;
import org.jmolecules.ddd.types.Identifier;

public class ContactPoint implements Entity<Customer, ContactPoint.ContactPointId> {
    private final ContactPointId id = new ContactPointId(UUID.randomUUID());

    @Override
    public ContactPointId getId() {
        return id;
    }

    record ContactPointId(UUID id) implements Identifier {}
}
