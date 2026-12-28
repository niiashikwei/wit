using Shipping.Application.Abstractions;

namespace Shipping.Application.Shipments;

public sealed record DispatchShipment(Guid Id) : ICommand;

public sealed class DispatchShipmentHandler : ICommandHandler<DispatchShipment>
{
    public Task Handle(DispatchShipment command, CancellationToken ct) => Task.CompletedTask;
}
