using Shipping.Domain.Kernel;

namespace Shipping.Domain.Shipments.Routing;

internal sealed class RouteFinder : IDomainService
{
    public IReadOnlyList<string> Route(Shipment shipment) => Array.Empty<string>();
}
