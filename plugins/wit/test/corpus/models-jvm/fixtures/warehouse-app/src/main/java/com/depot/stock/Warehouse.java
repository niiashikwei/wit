package com.depot.stock;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;

import java.util.ArrayList;
import java.util.List;

@Entity
public class Warehouse {

    @Id
    @Column(name = "code", length = 8)
    private String code;

    private String city;

    @Column(name = "capacity_m3")
    private int capacity;

    @OneToMany(mappedBy = "warehouse")
    private List<StockItem> items = new ArrayList<>();
}
