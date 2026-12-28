package example.inventory;

@org.jmolecules.ddd.annotation.AggregateRoot
public class InventoryItem {
    private Sku sku;
    private int onHand;
}
