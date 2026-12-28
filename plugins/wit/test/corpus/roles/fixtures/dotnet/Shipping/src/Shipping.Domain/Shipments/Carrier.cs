using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments;

public sealed class Carrier : AggregateRoot<Guid>
{
    public Code CarrierCode { get; private set; } = new("UPS");

    public sealed record Code(string Value) : ValueObject;
}
