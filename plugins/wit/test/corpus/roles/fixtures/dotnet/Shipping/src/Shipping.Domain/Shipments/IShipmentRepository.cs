using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments;

public interface IShipmentRepository : IRepository<Shipment, ShipmentId>
{
    Task<IReadOnlyList<Shipment>> InTransitAsync();
}
