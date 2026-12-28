namespace Shipping.Domain.Shipments;

public class Depot : Shipping.Domain.Kernel.AggregateRoot<Guid>
{
    public string City { get; private set; } = "";
}
