package dev.streams.store;

import jakarta.persistence.*;

@Entity
@Table(name = "subscribers")
public class Subscriber {

    @Id
    @GeneratedValue
    private Long id;

    @Column(unique = true)
    private String endpoint;

    @OneToOne(cascade = CascadeType.ALL)
    @JoinColumn(name = "cursor_id")
    private Cursor cursor;

    @Enumerated(EnumType.STRING)
    private Status status = Status.ACTIVE;

    private boolean active;

    public enum Status {
        ACTIVE,
        PAUSED;

        private final int weight = ordinal();
    }
}
