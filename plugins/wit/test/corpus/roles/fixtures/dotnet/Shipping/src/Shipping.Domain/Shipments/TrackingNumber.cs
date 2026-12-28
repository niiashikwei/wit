using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments;

public sealed record TrackingNumber(string Value) : ValueObject
{
    public override string ToString() => Value;
}

public sealed record Weight(decimal Kg) : ValueObject;
