package com.acme.store.domain;

import javax.persistence.*;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "products")
public class Product {

    @Id
    @Column(name = "sku", length = 32)
    private String code;

    private String title;

    @Lob
    private String description;

    @Embedded
    @AttributeOverride(name = "cents", column = @Column(name = "price_cents"))
    @AttributeOverride(name = "currency", column = @Column(name = "price_currency"))
    private Money price;

    @ManyToMany
    @JoinTable(name = "product_categories",
        joinColumns = @JoinColumn(name = "product_sku"),
        inverseJoinColumns = @JoinColumn(name = "category_id"))
    private Set<Category> categories = new HashSet<>();

    @ElementCollection
    @CollectionTable(name = "product_images", joinColumns = @JoinColumn(name = "product_sku"))
    @Column(name = "url")
    private List<String> imageUrls = new ArrayList<>();

    protected Product() {
    }

    public String getCode() { return code; }

    public Money getPrice() { return price; }
}
