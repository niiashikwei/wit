package com.acme.ordering.application;

import com.acme.ordering.domain.model.OrderId;
import com.acme.ordering.domain.model.OrderRepository;
import com.acme.ordering.domain.service.OrderPricingService;
import com.acme.ordering.domain.exception.OrderNotFoundException;
import org.springframework.stereotype.Service;

@Service
public class CheckoutService {
    private final OrderRepository orders;
    private final OrderPricingService pricing;

    public CheckoutService(OrderRepository orders, OrderPricingService pricing) {
        this.orders = orders;
        this.pricing = pricing;
    }

    public String quote(OrderId id) {
        var order = orders.findById(id).orElseThrow(() -> new OrderNotFoundException(id.toString()));
        return order.total().plus(pricing.shippingFor(order)).toString();
    }
}
