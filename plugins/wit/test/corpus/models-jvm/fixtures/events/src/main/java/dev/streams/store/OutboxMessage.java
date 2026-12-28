package dev.streams.store;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;

import java.time.Instant;
import java.util.UUID;

@Entity
public class OutboxMessage {

    @Id
    private UUID id;

    private String topic;

    @Column(name = "message_key")
    private String key;

    @Lob
    private byte[] body;

    @Column(name = "created_at")
    private Instant createdAt;

    @Column(name = "sent_at")
    private Instant sentAt;
}
