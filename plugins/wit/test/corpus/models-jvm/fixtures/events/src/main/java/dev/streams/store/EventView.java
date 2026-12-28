package dev.streams.store;

import java.time.Instant;
import java.util.UUID;

public record EventView(UUID streamId, long sequence, String type, Instant recordedAt) {
}
