package example.order;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.jmolecules.ddd.annotation.AggregateRoot;
import org.jmolecules.ddd.annotation.Identity;
import org.jmolecules.ddd.types.Identifier;

@AggregateRoot
public class Order {

    private final @Identity OrderId id;
    private final List<LineItem> lineItems = new ArrayList<>();

    public Order() {
        this.id = new OrderId(UUID.randomUUID());
    }

    public Order add(LineItem item) {
        lineItems.add(item);
        return this;
    }

    public record OrderId(UUID id) implements Identifier {}
}
