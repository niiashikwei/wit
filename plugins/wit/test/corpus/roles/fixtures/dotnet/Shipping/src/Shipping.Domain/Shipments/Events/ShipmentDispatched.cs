using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments.Events;

public sealed record ShipmentDispatched(ShipmentId Id) : IDomainEvent;
