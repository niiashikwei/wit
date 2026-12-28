package dev.streams.store;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "event_store")
public class StoredEvent {

    @EmbeddedId
    private EventKey key;

    @Column(name = "event_type", nullable = false)
    private String type;

    @Lob
    @Column(columnDefinition = "jsonb")
    private String payload;

    @Column(name = "recorded_at")
    private Instant recordedAt;

    @Version
    private Long version;

    @ElementCollection
    @CollectionTable(name = "event_tags", joinColumns = {
        @JoinColumn(name = "stream_id"),
        @JoinColumn(name = "sequence")
    })
    @Column(name = "tag")
    private Set<String> tags = new HashSet<>();
}
