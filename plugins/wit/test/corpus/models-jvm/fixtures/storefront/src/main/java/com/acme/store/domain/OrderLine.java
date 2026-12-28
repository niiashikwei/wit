package com.acme.store.domain;

import javax.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(name = "order_lines")
public class OrderLine {

    @Id
    @GeneratedValue
    private Long id;

    @ManyToOne(optional = false)
    private Order order;

    @ManyToOne
    private Product product;

    private int quantity;

    @Column(name = "unit_price_cents")
    private long unitPriceCents;

    private transient BigDecimal lineTotal;

    public BigDecimal lineTotal() {
        if (lineTotal == null) lineTotal = BigDecimal.valueOf(unitPriceCents * quantity, 2);
        return lineTotal;
    }
}
