using MediatR;

namespace Shipping.Application.Shipments;

public sealed record ShipmentDto(Guid Id, string Status);

public sealed record GetShipment(Guid Id) : IRequest<ShipmentDto?>;

public sealed class GetShipmentHandler : IRequestHandler<GetShipment, ShipmentDto?>
{
    public Task<ShipmentDto?> Handle(GetShipment request, CancellationToken ct) => Task.FromResult<ShipmentDto?>(null);
}
