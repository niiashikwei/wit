package com.acme.inventory.domain;

public record StockItem(String sku, String name, int quantity, long priceCents) {}
