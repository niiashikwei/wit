package com.acme.store.domain;

import javax.persistence.*;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "customers", uniqueConstraints = @UniqueConstraint(columnNames = {"email"}))
public class Customer {

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "customer_seq")
    @SequenceGenerator(name = "customer_seq", sequenceName = "customer_seq", allocationSize = 50)
    private Long id;

    @Column(nullable = false, length = 320)
    private String email;

    @Column(name = "display_name")
    private String displayName;

    @Embedded
    @AttributeOverrides({
        @AttributeOverride(name = "street", column = @Column(name = "billing_street")),
        @AttributeOverride(name = "city", column = @Column(name = "billing_city")),
        @AttributeOverride(name = "postcode", column = @Column(name = "billing_postcode"))
    })
    private Address billingAddress;

    @Embedded
    @AttributeOverride(name = "street", column = @Column(name = "ship_street"))
    @AttributeOverride(name = "city", column = @Column(name = "ship_city"))
    @AttributeOverride(name = "postcode", column = @Column(name = "ship_postcode"))
    private Address shippingAddress;

    @Column(name = "created_at", updatable = false)
    private Instant createdAt;

    @OneToMany(mappedBy = "customer", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Order> orders = new ArrayList<>();

    @Transient
    private int cachedOrderCount;

    protected Customer() {
    }

    public Customer(String email) {
        this.email = email;
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }

    public String getEmail() { return email; }

    public String getDisplayName() { return displayName; }

    public void setDisplayName(String displayName) { this.displayName = displayName; }

    public Address getBillingAddress() { return billingAddress; }

    public Address getShippingAddress() { return shippingAddress; }

    public List<Order> getOrders() { return orders; }

    public int orderCount() {
        if (cachedOrderCount == 0) cachedOrderCount = orders.size();
        return cachedOrderCount;
    }
}
