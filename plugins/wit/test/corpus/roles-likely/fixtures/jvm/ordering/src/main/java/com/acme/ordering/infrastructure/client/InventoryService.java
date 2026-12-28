package com.acme.ordering.infrastructure.client;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

@Component
public class InventoryService {
    private final RestTemplate rest;

    public InventoryService(RestTemplate rest) {
        this.rest = rest;
    }

    public int available(String sku) {
        Integer n = rest.getForObject("http://inventory/api/stock/{sku}", Integer.class, sku);
        return n == null ? 0 : n;
    }
}
