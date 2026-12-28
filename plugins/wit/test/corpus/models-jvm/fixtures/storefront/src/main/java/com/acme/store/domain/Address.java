package com.acme.store.domain;

import javax.persistence.Column;
import javax.persistence.Embeddable;

/** A postal address, embedded in whatever owns it: it has no table of its own. */
@Embeddable
public class Address {

    private String street;

    private String city;

    @Column(length = 16)
    private String postcode;

    protected Address() {
    }

    public Address(String street, String city, String postcode) {
        this.street = street;
        this.city = city;
        this.postcode = postcode;
    }

    public String getStreet() { return street; }

    public String getCity() { return city; }

    public String getPostcode() { return postcode; }
}
