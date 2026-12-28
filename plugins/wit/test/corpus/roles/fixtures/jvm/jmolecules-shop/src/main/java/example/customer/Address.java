package example.customer;

import org.jmolecules.ddd.types.ValueObject;

public record Address(String street, String city, String zip) implements ValueObject {}
