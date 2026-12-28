package com.paysvc.billing;

import jakarta.persistence.*;
import org.hibernate.annotations.Formula;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Entity(name = "Bill")
@Table(name = "invoices")
public class Invoice {

    @Id
    @GeneratedValue
    private Long id;

    @Column(name = "invoice_no", unique = true)
    private String number;

    @Column(name = "due_on")
    private LocalDate dueOn;

    @Formula("(select coalesce(sum(p.amount_cents), 0) from payments p where p.invoice_id = id)")
    private Long paidCents;

    @OneToMany(mappedBy = "invoice")
    private List<Payment> payments = new ArrayList<>();

    @ManyToOne
    @JoinColumn(name = "account_id")
    private Account account;
}
