namespace Ordering.API.Application.DomainEventHandlers;

using MediatR;

public class ValidateOrAddBuyerAggregateWhenOrderStartedDomainEventHandler
    : INotificationHandler<OrderStartedDomainEvent>
{
    public Task Handle(OrderStartedDomainEvent domainEvent, CancellationToken cancellationToken) => Task.CompletedTask;
}
