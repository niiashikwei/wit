package net.arena.api;

import java.util.List;
import java.util.Optional;

/** Pairs players into matches. */
public interface Matchmaker {
    void enqueue(Player player);

    void dequeue(String playerId);

    Optional<List<Player>> nextMatch();

    int queued();
}
