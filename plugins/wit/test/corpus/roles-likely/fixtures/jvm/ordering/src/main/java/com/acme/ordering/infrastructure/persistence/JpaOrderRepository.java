package com.acme.ordering.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.UUID;

public interface JpaOrderRepository extends JpaRepository<OrderJpaEntity, UUID> {
    long countByCustomerId(String customerId);
}
