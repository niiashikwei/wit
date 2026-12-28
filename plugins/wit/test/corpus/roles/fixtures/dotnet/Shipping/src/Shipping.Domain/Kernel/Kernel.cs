namespace Shipping.Domain.Kernel;

public abstract class Entity<TId> where TId : notnull
{
    public TId Id { get; protected init; } = default!;
}

public abstract class AggregateRoot<TId> : Entity<TId> where TId : notnull
{
    private readonly List<IDomainEvent> _events = new();
}

public abstract record ValueObject;

public interface IValueObject { }

public interface IDomainEvent { }

public interface IRepository<T, in TId> where T : AggregateRoot<TId> where TId : notnull
{
    Task<T?> FindAsync(TId id);
}

public interface IDomainService { }
