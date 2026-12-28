package com.acme.store.web;

import com.acme.store.domain.OrderStatus;

/** What the API returns for an order: never stored. */
public record OrderDto(Long id, OrderStatus status, long totalCents, String currency) {

    public static final String TYPE = "order";

    public boolean isOpen() {
        return status == OrderStatus.OPEN;
    }
}
