package org.shelf.lending;

import org.shelf.catalog.Book;

import javax.persistence.*;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = Tables.LOANS)
public class Loan {

    @Id
    @GeneratedValue
    private Long id;

    @ManyToOne
    @JoinColumn(name = "member_id")
    private Member member;

    @ManyToOne
    @JoinColumn(name = "book_id")
    private Book book;

    @Column(name = "due_on")
    private LocalDate dueOn;

    @Column(name = "returned_at")
    private Instant returnedAt;
}
