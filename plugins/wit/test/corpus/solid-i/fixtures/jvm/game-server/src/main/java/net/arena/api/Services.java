package net.arena.api;

import java.io.IOException;
import java.util.List;
import java.util.Map;

public interface Services {
    interface Leaderboard {
        void submit(String playerId, long score);

        List<Map.Entry<String, Long>> top(int n);

        long rankOf(String playerId);

        void resetSeason();
    }

    interface ChatFilter {
        String clean(String message);

        boolean isAllowed(String message);

        void addWord(String word);

        void removeWord(String word);
    }

    interface ReplayStore {
        String save(byte[] replay) throws IOException;

        byte[] load(String id) throws IOException;

        List<String> list(String playerId);

        void delete(String id) throws IOException;
    }

    interface ReadableSettings {
        String get(String key);

        Map<String, String> all();
    }

    interface Settings extends ReadableSettings {
        void set(String key, String value);

        void reload();
    }

    interface AntiCheat {
        boolean validateMove(String playerId, double x, double y, long tick);

        void flag(String playerId, String reason);

        int strikes(String playerId);
    }
}
