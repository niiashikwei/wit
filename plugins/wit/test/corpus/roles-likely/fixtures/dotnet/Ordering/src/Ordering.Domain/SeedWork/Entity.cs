using MediatR;

namespace Ordering.Domain.SeedWork;

public abstract class Entity
{
    private List<INotification> _domainEvents;

    public virtual int Id { get; protected set; }

    public IReadOnlyCollection<INotification> DomainEvents => _domainEvents?.AsReadOnly();

    public void AddDomainEvent(INotification eventItem)
    {
        _domainEvents ??= new List<INotification>();
        _domainEvents.Add(eventItem);
    }

    public bool IsTransient() => Id == default;
}
