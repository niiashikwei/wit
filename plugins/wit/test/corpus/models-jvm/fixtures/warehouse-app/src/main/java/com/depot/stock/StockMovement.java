package com.depot.stock;

import jakarta.persistence.*;
import org.hibernate.annotations.Formula;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;

@Entity
@Table(name = "stock_movements")
public class StockMovement {

    private static final AtomicLong COUNTER = new AtomicLong();

    @Id
    @GeneratedValue
    private Long id;

    @ManyToOne(optional = false)
    @JoinColumn(name = "item_id")
    private StockItem item;

    @ManyToOne
    @JoinColumn(name = "from_code")
    private Warehouse from;

    @ManyToOne
    @JoinColumn(name = "to_code")
    private Warehouse to;

    private int delta;

    @Column(name = "moved_at")
    private Instant movedAt;

    @Transient
    private String label;

    @Formula("abs(delta)")
    private int magnitude;

    public long next() {
        return COUNTER.incrementAndGet();
    }
}
