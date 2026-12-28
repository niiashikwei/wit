using Shipping.Application.Abstractions;
using Shipping.Domain.Shipments;

namespace Shipping.Application.Shipments;

public sealed class ShipmentService(IShipmentRepository shipments) : IApplicationService
{
    public Task<IReadOnlyList<Shipment>> InTransit() => shipments.InTransitAsync();
}
