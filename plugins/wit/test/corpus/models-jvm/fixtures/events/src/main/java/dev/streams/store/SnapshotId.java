package dev.streams.store;

import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

/** The composite key class named by {@code @IdClass}: no table of its own. */
public class SnapshotId implements Serializable {

    private UUID streamId;

    private long version;

    @Override
    public boolean equals(Object o) {
        return o instanceof SnapshotId other && Objects.equals(streamId, other.streamId) && version == other.version;
    }

    @Override
    public int hashCode() {
        return Objects.hash(streamId, version);
    }
}
