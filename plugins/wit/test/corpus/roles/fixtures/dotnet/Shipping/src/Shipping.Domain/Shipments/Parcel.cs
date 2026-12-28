using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments;

public readonly record struct ParcelId(Guid Value) : IValueObject;

public sealed class Parcel : Entity<ParcelId>
{
    public Weight Weight { get; private set; } = new(0);
}
