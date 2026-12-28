package com.acme.store.domain;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import javax.persistence.*;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "orders")
public class Order {

    private static final Logger log = LoggerFactory.getLogger(Order.class);

    @Id
    @GeneratedValue
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    @Enumerated(EnumType.STRING)
    @Column(length = 16)
    private OrderStatus status = OrderStatus.OPEN;

    @Embedded
    private Money total;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderLine> lines = new ArrayList<>();

    @Version
    private int version;

    @Column(name = "placed_at")
    private Instant placedAt;

    protected Order() {
    }

    public Order(Customer customer) {
        this.customer = customer;
    }

    public void place() {
        log.info("placing order {}", id);
        this.status = OrderStatus.PLACED;
        this.placedAt = Instant.now();
    }

    @Transient
    public boolean isOpen() {
        return status == OrderStatus.OPEN;
    }

    public List<OrderLine> getLines() { return lines; }
}
