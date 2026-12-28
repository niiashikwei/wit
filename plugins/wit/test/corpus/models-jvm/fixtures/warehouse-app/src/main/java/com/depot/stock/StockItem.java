package com.depot.stock;

import jakarta.persistence.*;

import java.util.List;

@Entity(name = "Item")
@Table(name = "inventory_items", indexes = { @Index(name = "ix_sku", columnList = "sku") })
public class StockItem {

    @Id
    @GeneratedValue
    private Long id;

    @Column(nullable = false)
    private String sku;

    private int quantity;

    @ManyToOne(fetch = FetchType.LAZY)
    private Warehouse warehouse;

    @ManyToOne
    @JoinColumn(name = "supplier_ref", referencedColumnName = "ref")
    private Supplier supplier;

    @Convert(converter = TagsConverter.class)
    private List<String> tags;
}
