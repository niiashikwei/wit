package com.acme.ordering.domain.model;

import java.util.ArrayList;
import java.util.List;

public class Order {
    private final OrderId id;
    private final CustomerId customerId;
    private final List<OrderLine> lines = new ArrayList<>();
    private OrderStatus status = OrderStatus.DRAFT;

    public Order(OrderId id, CustomerId customerId) {
        this.id = id;
        this.customerId = customerId;
    }

    public void addLine(String sku, int quantity, Money unitPrice) {
        if (status != OrderStatus.DRAFT) throw new IllegalStateException("not a draft");
        lines.add(new OrderLine(sku, quantity, unitPrice));
    }

    public OrderPlacedEvent place() {
        status = OrderStatus.PLACED;
        return new OrderPlacedEvent(id, total());
    }

    public Money total() {
        return lines.stream().map(OrderLine::total).reduce(Money.zero("EUR"), Money::plus);
    }

    public OrderId id() { return id; }
}
