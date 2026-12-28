package org.shelf.lending;

import javax.persistence.*;
import java.util.List;

@Entity
@Table(name = "members")
public class Member {

    @Id
    @GeneratedValue
    private Long id;

    @Column(name = "card_no")
    private String cardNumber;

    private String name;

    private String email;

    @OneToMany(mappedBy = "member")
    private List<Loan> loans;
}
