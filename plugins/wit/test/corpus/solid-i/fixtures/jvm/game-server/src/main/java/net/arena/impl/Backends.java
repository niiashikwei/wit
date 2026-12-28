package net.arena.impl;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.AbstractMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import net.arena.api.Services;
import redis.clients.jedis.Jedis;

public final class Backends {
    private Backends() {}

    public static final class RedisLeaderboard implements Services.Leaderboard {
        private final Jedis jedis;
        private final String key;

        public RedisLeaderboard(Jedis jedis, String season) {
            this.jedis = jedis;
            this.key = "lb:" + season;
        }

        @Override
        public void submit(String playerId, long score) {
            jedis.zadd(key, score, playerId);
        }

        @Override
        public List<Map.Entry<String, Long>> top(int n) {
            return jedis.zrevrangeWithScores(key, 0, n - 1).stream()
                    .map(t -> (Map.Entry<String, Long>) new AbstractMap.SimpleEntry<>(t.getElement(), (long) t.getScore())).toList();
        }

        @Override
        public long rankOf(String playerId) {
            Long r = jedis.zrevrank(key, playerId);
            return r == null ? -1 : r + 1;
        }

        @Override
        public void resetSeason() {
            jedis.del(key);
        }
    }

    public static final class LocalLeaderboard implements Services.Leaderboard {
        private final Map<String, Long> scores = new ConcurrentHashMap<>();

        @Override
        public void submit(String playerId, long score) {
            scores.merge(playerId, score, Math::max);
        }

        @Override
        public List<Map.Entry<String, Long>> top(int n) {
            return scores.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed()).limit(n).toList();
        }

        @Override
        public long rankOf(String playerId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void resetSeason() {
            throw new UnsupportedOperationException();
        }
    }

    public static final class WordListChatFilter implements Services.ChatFilter {
        private final Set<String> words = new HashSet<>();

        @Override
        public String clean(String message) {
            String out = message;
            for (String w : words) out = out.replaceAll("(?i)\\b" + w + "\\b", "*".repeat(w.length()));
            return out;
        }

        @Override
        public boolean isAllowed(String message) {
            return clean(message).equals(message);
        }

        @Override
        public void addWord(String word) {
            words.add(word.toLowerCase());
        }

        @Override
        public void removeWord(String word) {
            words.remove(word.toLowerCase());
        }
    }

    public static final class PermissiveChatFilter implements Services.ChatFilter {
        @Override
        public String clean(String message) {
            return message;
        }

        @Override
        public boolean isAllowed(String message) {
            return true;
        }

        @Override
        public void addWord(String word) {}

        @Override
        public void removeWord(String word) {}
    }

    public static final class DiskReplayStore implements Services.ReplayStore {
        private final Path dir;

        public DiskReplayStore(Path dir) {
            this.dir = dir;
        }

        @Override
        public String save(byte[] replay) throws IOException {
            String id = UUID.randomUUID().toString();
            Files.write(dir.resolve(id + ".replay"), replay);
            return id;
        }

        @Override
        public byte[] load(String id) throws IOException {
            return Files.readAllBytes(dir.resolve(id + ".replay"));
        }

        @Override
        public List<String> list(String playerId) {
            throw new UnsupportedOperationException("replays are not indexed by player yet");
        }

        @Override
        public void delete(String id) throws IOException {
            Files.deleteIfExists(dir.resolve(id + ".replay"));
        }
    }

    public static final class FileSettings implements Services.Settings {
        private final Path file;
        private final Properties props = new Properties();

        public FileSettings(Path file) throws IOException {
            this.file = file;
            reload();
        }

        @Override
        public String get(String key) {
            return props.getProperty(key);
        }

        @Override
        public Map<String, String> all() {
            Map<String, String> out = new HashMap<>();
            props.forEach((k, v) -> out.put(String.valueOf(k), String.valueOf(v)));
            return out;
        }

        @Override
        public void set(String key, String value) {
            throw new UnsupportedOperationException("settings are read from " + file);
        }

        @Override
        public void reload() {
            try (var in = Files.newInputStream(file)) {
                props.clear();
                props.load(in);
            } catch (IOException e) {
                throw new java.io.UncheckedIOException(e);
            }
        }
    }

    public static final class SpeedAntiCheat implements Services.AntiCheat {
        private final Map<String, double[]> last = new ConcurrentHashMap<>();
        private final Map<String, Integer> strikes = new ConcurrentHashMap<>();

        @Override
        public boolean validateMove(String playerId, double x, double y, long tick) {
            double[] prev = last.put(playerId, new double[] {x, y, tick});
            if (prev == null) return true;
            double dist = Math.hypot(x - prev[0], y - prev[1]);
            return dist / Math.max(1, tick - prev[2]) < 12.0;
        }

        @Override
        public void flag(String playerId, String reason) {
        }

        @Override
        public int strikes(String playerId) {
            return strikes.getOrDefault(playerId, 0);
        }
    }

    public abstract static class BaseAntiCheat implements Services.AntiCheat {
        protected final Map<String, Integer> strikes = new ConcurrentHashMap<>();

        @Override
        public void flag(String playerId, String reason) {
            strikes.merge(playerId, 1, Integer::sum);
        }

        @Override
        public int strikes(String playerId) {
            throw new UnsupportedOperationException("not implemented");
        }
    }
}
