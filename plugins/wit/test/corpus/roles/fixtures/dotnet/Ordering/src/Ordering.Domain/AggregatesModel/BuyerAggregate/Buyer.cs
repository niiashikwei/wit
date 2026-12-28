namespace Ordering.Domain.AggregatesModel.BuyerAggregate;

using Ordering.Domain.SeedWork;

public class Buyer
    : Entity, IAggregateRoot
{
    public string IdentityGuid { get; private set; }
    public string Name { get; private set; }

    private List<PaymentMethod> _paymentMethods;
}
