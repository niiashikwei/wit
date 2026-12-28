package example.customer;

import java.util.UUID;

import org.jmolecules.ddd.types.AggregateRoot;
import org.jmolecules.ddd.types.Identifier;

public class Customer implements AggregateRoot<Customer, Customer.CustomerId> {

    private final CustomerId id;
    private Address address;

    public Customer(Address address) {
        this.id = new CustomerId(UUID.randomUUID());
        this.address = address;
    }

    @Override
    public CustomerId getId() {
        return id;
    }

    public record CustomerId(UUID id) implements Identifier {}
}
