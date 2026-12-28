package com.acme.ordering.application.command;

import java.util.List;

public record PlaceOrderCommand(String customerId, List<Line> lines) {
    public record Line(String sku, int quantity) {}
}
