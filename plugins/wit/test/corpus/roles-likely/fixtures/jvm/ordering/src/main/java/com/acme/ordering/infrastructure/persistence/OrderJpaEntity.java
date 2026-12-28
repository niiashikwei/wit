package com.acme.ordering.infrastructure.persistence;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "orders")
public class OrderJpaEntity {
    @Id
    private UUID id;

    @Column(name = "customer_id")
    private String customerId;

    private String status;

    protected OrderJpaEntity() {}
}
