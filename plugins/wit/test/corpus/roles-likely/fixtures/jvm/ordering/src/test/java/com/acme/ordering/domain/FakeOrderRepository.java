package com.acme.ordering.domain;

import com.acme.ordering.domain.model.*;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

public class FakeOrderRepository implements OrderRepository {
    private final Map<OrderId, Order> store = new HashMap<>();

    @Override
    public Optional<Order> findById(OrderId id) {
        return Optional.ofNullable(store.get(id));
    }

    @Override
    public void save(Order order) {
        store.put(order.id(), order);
    }
}
