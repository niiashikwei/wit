using System.ComponentModel.DataAnnotations.Schema;

namespace Inventory.Domain.Common;

public abstract class BaseEntity
{
    public Guid Id { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset? UpdatedAt { get; set; }

    private readonly List<DomainEvent> _domainEvents = new();

    [NotMapped]
    public IReadOnlyCollection<DomainEvent> DomainEvents => _domainEvents.AsReadOnly();

    public void AddDomainEvent(DomainEvent domainEvent) => _domainEvents.Add(domainEvent);
}

public abstract class DomainEvent
{
    public DateTimeOffset OccurredAt { get; set; } = DateTimeOffset.UtcNow;
}
