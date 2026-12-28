using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments;

public readonly record struct ShipmentId(Guid Value) : IValueObject;

public sealed class Shipment : AggregateRoot<ShipmentId>
{
    private readonly List<Parcel> _parcels = new();

    public TrackingNumber? Tracking { get; private set; }
}
