package com.acme.ordering.domain.service;

import org.junit.jupiter.api.Test;
import com.acme.ordering.domain.model.*;

class OrderPricingServiceTest {
    private final OrderPricingService service = new OrderPricingService(Money.zero("EUR"));

    @Test
    void freeShippingAboveThreshold() {
        service.shippingFor(new Order(OrderId.generate(), new CustomerId("c")));
    }
}
