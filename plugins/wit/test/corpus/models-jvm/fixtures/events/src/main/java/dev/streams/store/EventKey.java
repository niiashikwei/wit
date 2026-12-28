package dev.streams.store;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.io.Serializable;
import java.util.UUID;

@Embeddable
public class EventKey implements Serializable {

    @Column(name = "stream_id")
    private UUID streamId;

    private long sequence;

    protected EventKey() {
    }

    public EventKey(UUID streamId, long sequence) {
        this.streamId = streamId;
        this.sequence = sequence;
    }
}
