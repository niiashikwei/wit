package net.arena.impl;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.ConcurrentSkipListSet;
import net.arena.api.Matchmaker;
import net.arena.api.Player;

public final class RatingMatchmaker implements Matchmaker {
    private final ConcurrentSkipListSet<Player> queue =
            new ConcurrentSkipListSet<>(Comparator.comparingInt(Player::rating).thenComparing(Player::id));
    private final int teamSize;

    public RatingMatchmaker(int teamSize) {
        this.teamSize = teamSize;
    }

    @Override
    public void enqueue(Player player) {
        queue.add(player);
    }

    @Override
    public void dequeue(String playerId) {
        queue.removeIf(p -> p.id().equals(playerId));
    }

    @Override
    public Optional<List<Player>> nextMatch() {
        if (queue.size() < teamSize * 2) return Optional.empty();
        List<Player> match = new ArrayList<>();
        for (int i = 0; i < teamSize * 2; i++) match.add(queue.pollFirst());
        return Optional.of(match);
    }

    @Override
    public int queued() {
        return queue.size();
    }
}

final class FifoMatchmaker implements Matchmaker {
    private final java.util.ArrayDeque<Player> queue = new java.util.ArrayDeque<>();

    @Override
    public void enqueue(Player player) {
        queue.addLast(player);
    }

    @Override
    @SuppressWarnings("unused")
    public void dequeue(String playerId) {
        throw new UnsupportedOperationException("FIFO queues cannot drop a player");
    }

    @Override
    public Optional<List<Player>> nextMatch() {
        if (queue.size() < 2) return Optional.empty();
        return Optional.of(List.of(queue.pollFirst(), queue.pollFirst()));
    }

    @Override
    public int queued() {
        return queue.size();
    }
}
