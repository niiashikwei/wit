package com.acme.ordering.domain.model;

public record CustomerId(String value) {
    public CustomerId {
        if (value == null || value.isBlank()) throw new IllegalArgumentException("customer id");
    }
}
