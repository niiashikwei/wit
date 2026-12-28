package com.acme.ordering.application;

import com.acme.ordering.application.command.PlaceOrderCommand;
import com.acme.ordering.domain.model.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderApplicationService {
    private final OrderRepository orders;

    public OrderApplicationService(OrderRepository orders) {
        this.orders = orders;
    }

    @Transactional
    public OrderId place(PlaceOrderCommand cmd) {
        Order order = new Order(OrderId.generate(), new CustomerId(cmd.customerId()));
        cmd.lines().forEach(l -> order.addLine(l.sku(), l.quantity(), Money.zero("EUR")));
        order.place();
        orders.save(order);
        return order.id();
    }
}
