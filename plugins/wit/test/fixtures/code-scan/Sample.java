// Java fixture: hand counts sit beside each row of the table in code-scan.test.ts.
package demo;

@Service
public class Orders<T extends Item> extends Base implements Runnable {
    private final Map<String, List<T>> byId = new HashMap<>();

    public Orders(Map<String, List<T>> seed, int limit) {
        super(seed);
    }

    @Override
    public <R> List<R> collect(List<? extends T> items, Function<T, R> fn) throws IOException {
        List<R> out = new ArrayList<>();
        for (T item : items) {
            if (item == null) continue;
            out.add(item.ok() ? fn.apply(item) : null);
        }
        Runnable r = () -> {
            if (out.isEmpty()) System.out.println("if while");
        };
        return out;
    }

    int depth(Node n) {
        try {
            return n == null ? 0 : 1 + depth(n.next);
        } catch (StackOverflowError | IllegalStateException e) {
            return -1;
        } finally {
            log('}');
        }
    }

    String label(int code) {
        return switch (code) {
            case 1, 2 -> "low";
            case 3 -> "mid";
            default -> {
                yield code > 9 && code < 99 ? "two" : "many";
            }
        };
    }
}
