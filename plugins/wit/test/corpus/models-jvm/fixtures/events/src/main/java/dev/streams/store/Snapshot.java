package dev.streams.store;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;

import java.util.UUID;

@Entity
@Table(name = "snapshots")
@IdClass(SnapshotId.class)
public class Snapshot {

    @Id
    @Column(name = "stream_id")
    private UUID streamId;

    @Id
    private long version;

    @Lob
    private byte[] state;
}
