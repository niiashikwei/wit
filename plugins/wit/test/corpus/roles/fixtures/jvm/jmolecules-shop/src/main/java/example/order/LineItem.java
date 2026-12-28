package example.order;

import org.jmolecules.ddd.annotation.Entity;

@Entity
public class LineItem {
    private final String sku;
    private final Quantity quantity;

    LineItem(String sku, Quantity quantity) {
        this.sku = sku;
        this.quantity = quantity;
    }
}
