namespace Banking.Domain.Common;

public abstract class AggregateRoot<TId>
{
    private readonly List<object> _events = new();

    public TId Id { get; protected init; } = default!;

    protected void Raise(object @event) => _events.Add(@event);
}
