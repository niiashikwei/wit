package com.acme.ordering.domain.model;

import java.time.Instant;

public record OrderPlacedEvent(OrderId orderId, Money total, Instant occurredAt) {
    public OrderPlacedEvent(OrderId orderId, Money total) {
        this(orderId, total, Instant.now());
    }
}
