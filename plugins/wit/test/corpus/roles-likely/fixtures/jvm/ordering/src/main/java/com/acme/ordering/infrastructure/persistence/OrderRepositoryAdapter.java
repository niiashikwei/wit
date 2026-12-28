package com.acme.ordering.infrastructure.persistence;

import com.acme.ordering.domain.model.Order;
import com.acme.ordering.domain.model.OrderId;
import com.acme.ordering.domain.model.OrderRepository;
import org.springframework.stereotype.Component;
import java.util.Optional;

@Component
class OrderRepositoryAdapter implements OrderRepository {
    private final JpaOrderRepository jpa;

    OrderRepositoryAdapter(JpaOrderRepository jpa) {
        this.jpa = jpa;
    }

    @Override
    public Optional<Order> findById(OrderId id) {
        return jpa.findById(id.value()).map(e -> (Order) null);
    }

    @Override
    public void save(Order order) {
        jpa.save(new OrderJpaEntity());
    }
}
