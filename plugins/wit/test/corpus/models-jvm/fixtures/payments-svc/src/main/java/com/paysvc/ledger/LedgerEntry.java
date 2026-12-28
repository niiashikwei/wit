package com.paysvc.ledger;

import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.Column;
import org.springframework.data.relational.core.mapping.Table;

/** Spring Data JDBC, not JPA: written by the ledger's own repository. */
@Table("ledger_entries")
public class LedgerEntry {

    @Id
    private Long id;

    @Column("amount_cents")
    private long amountCents;

    @Column("posted_at")
    private java.time.Instant postedAt;
}
