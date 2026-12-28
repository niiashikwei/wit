package dev.streams.store;

import jakarta.persistence.*;

import java.util.Date;

@Entity
@Table(name = "cursors")
public class Cursor {

    @Id
    @GeneratedValue
    private Long id;

    @Column(name = "last_sequence")
    private long lastSequence;

    @OneToOne(mappedBy = "cursor")
    private Subscriber subscriber;

    @Temporal(TemporalType.TIMESTAMP)
    @Column(name = "moved_at")
    private Date movedAt;
}
