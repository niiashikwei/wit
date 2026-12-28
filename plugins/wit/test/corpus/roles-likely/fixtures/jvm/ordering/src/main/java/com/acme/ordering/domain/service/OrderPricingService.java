package com.acme.ordering.domain.service;

import com.acme.ordering.domain.model.Money;
import com.acme.ordering.domain.model.Order;

public class OrderPricingService {
    private final Money freeShippingThreshold;

    public OrderPricingService(Money freeShippingThreshold) {
        this.freeShippingThreshold = freeShippingThreshold;
    }

    public Money shippingFor(Order order) {
        return order.total().amount().compareTo(freeShippingThreshold.amount()) >= 0 ? Money.zero("EUR") : new Money(java.math.BigDecimal.valueOf(495, 2), "EUR");
    }
}
