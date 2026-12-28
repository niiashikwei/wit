package tickets.ddd;

public final class Kernel {
    private Kernel() {}

    public abstract static class Entity<ID> {
        protected ID id;
    }

    public abstract static class AggregateRoot<ID> extends Entity<ID> {}

    public interface ValueObject {}

    public interface Repository<T, ID> {
        java.util.Optional<T> byId(ID id);
    }

    public interface DomainService {}

    public interface ApplicationService {}

    public interface CommandHandler<C> {
        void handle(C command);
    }

    public interface QueryHandler<Q, R> {
        R handle(Q query);
    }

    public interface Command {}
}
