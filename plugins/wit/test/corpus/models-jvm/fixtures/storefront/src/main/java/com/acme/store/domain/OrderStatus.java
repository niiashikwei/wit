package com.acme.store.domain;

public enum OrderStatus {
    OPEN,
    PLACED,
    SHIPPED,
    CANCELLED;

    private final String label = name().toLowerCase();

    public String label() {
        return label;
    }
}
