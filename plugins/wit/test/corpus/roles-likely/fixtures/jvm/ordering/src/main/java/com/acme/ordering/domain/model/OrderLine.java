package com.acme.ordering.domain.model;

public class OrderLine {
    private final String sku;
    private int quantity;
    private final Money unitPrice;

    OrderLine(String sku, int quantity, Money unitPrice) {
        this.sku = sku;
        this.quantity = quantity;
        this.unitPrice = unitPrice;
    }

    void increase(int by) {
        quantity += by;
    }

    Money total() {
        return unitPrice.times(quantity);
    }
}
