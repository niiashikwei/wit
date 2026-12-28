package com.paysvc.billing;

import jakarta.persistence.Column;
import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;

@Entity
@DiscriminatorValue("BANK")
public class BankTransfer extends Payment {

    private String iban;

    @Column(name = "bank_reference")
    private String reference;

    @Override
    public String describe() {
        return "transfer " + reference;
    }
}
