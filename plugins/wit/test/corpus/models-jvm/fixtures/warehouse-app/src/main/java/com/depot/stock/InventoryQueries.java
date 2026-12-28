package com.depot.stock;

public final class InventoryQueries {

    public static final String LOW_STOCK = "select i from Item i where i.quantity < :min";

    public static final String BY_WAREHOUSE = "select i from Item i where i.warehouse.code = :code";

    private InventoryQueries() {
    }
}
