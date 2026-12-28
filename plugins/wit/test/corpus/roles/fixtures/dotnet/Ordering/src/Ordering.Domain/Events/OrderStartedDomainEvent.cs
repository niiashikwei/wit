namespace Ordering.Domain.Events;

using MediatR;

public record class OrderStartedDomainEvent(
    Order Order,
    string UserId,
    string UserName) : INotification;
