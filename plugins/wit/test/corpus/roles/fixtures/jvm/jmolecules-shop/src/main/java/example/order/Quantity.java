package example.order;

import org.jmolecules.ddd.annotation.ValueObject;

@ValueObject
public record Quantity(int amount) {
    public Quantity {
        if (amount < 0) throw new IllegalArgumentException("amount");
    }
}
