namespace Ordering.Domain.SeedWork;

public abstract class Entity
{
    int? _requestedHashCode;
    public virtual int Id { get; protected set; }

    private List<INotification> _domainEvents;
    public IReadOnlyCollection<INotification> DomainEvents => _domainEvents?.AsReadOnly();
}
