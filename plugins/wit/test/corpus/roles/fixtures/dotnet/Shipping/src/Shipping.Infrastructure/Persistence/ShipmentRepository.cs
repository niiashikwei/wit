using Microsoft.EntityFrameworkCore;
using Shipping.Domain.Shipments;

namespace Shipping.Infrastructure.Persistence;

internal sealed class ShipmentRepository(ShippingDbContext db) : IShipmentRepository
{
    public Task<Shipment?> FindAsync(ShipmentId id) => db.Shipments.FindAsync(id).AsTask();

    public async Task<IReadOnlyList<Shipment>> InTransitAsync() => await db.Shipments.ToListAsync();
}
