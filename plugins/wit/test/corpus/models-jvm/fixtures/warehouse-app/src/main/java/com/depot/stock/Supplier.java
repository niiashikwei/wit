package com.depot.stock;

import jakarta.persistence.*;

@Entity
@Table(name = "suppliers")
public class Supplier {

    @Id
    @GeneratedValue
    private Long id;

    @Column(unique = true)
    private String ref;

    private String name;

    @Column(name = "contact_email")
    private String contactEmail;

    @Entity
    @Table(name = "supplier_contacts")
    public static class Contact {

        @Id
        @GeneratedValue
        private Long id;

        @ManyToOne
        @JoinColumn(name = "supplier_id")
        private Supplier supplier;

        private String phone;
    }

    static class Draft {

        private String name;

        private String ref;
    }
}
