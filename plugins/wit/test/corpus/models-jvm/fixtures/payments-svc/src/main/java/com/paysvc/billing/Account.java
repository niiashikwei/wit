package com.paysvc.billing;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;

@Entity(name = "BillingAccount")
public class Account {

    private static final int MAX_NAME = 120;

    @Id
    private Long id;

    private String name;

    @Column(name = "tax_id")
    private String taxId;

    public void rename(String name) {
        this.name = name.length() > MAX_NAME ? name.substring(0, MAX_NAME) : name;
    }
}
