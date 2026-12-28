package com.acme.ordering.domain.exception;

public class OrderNotFoundException extends RuntimeException {
    public OrderNotFoundException(String id) {
        super("order " + id + " not found");
    }
}
