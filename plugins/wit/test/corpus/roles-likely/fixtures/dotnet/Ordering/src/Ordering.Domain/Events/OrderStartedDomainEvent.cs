using MediatR;
using Ordering.Domain.AggregatesModel.OrderAggregate;

namespace Ordering.Domain.Events;

public record class OrderStartedDomainEvent(Order Order, string UserId) : INotification;
