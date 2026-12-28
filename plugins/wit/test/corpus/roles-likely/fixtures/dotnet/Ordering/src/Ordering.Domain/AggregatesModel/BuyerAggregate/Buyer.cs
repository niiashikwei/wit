using Ordering.Domain.SeedWork;

namespace Ordering.Domain.AggregatesModel.BuyerAggregate;

public class Buyer : Entity, IAggregateRoot
{
    private readonly List<PaymentMethod> _paymentMethods = new();

    public string IdentityGuid { get; private set; }
    public string Name { get; private set; }

    public IEnumerable<PaymentMethod> PaymentMethods => _paymentMethods.AsReadOnly();

    public Buyer(string identity, string name)
    {
        IdentityGuid = !string.IsNullOrWhiteSpace(identity) ? identity : throw new ArgumentNullException(nameof(identity));
        Name = name;
    }

    public PaymentMethod VerifyOrAddPaymentMethod(int cardTypeId, string alias, string cardNumber)
    {
        var existing = _paymentMethods.SingleOrDefault(p => p.IsEqualTo(cardTypeId, cardNumber));
        if (existing != null) return existing;
        var payment = new PaymentMethod(cardTypeId, alias, cardNumber);
        _paymentMethods.Add(payment);
        return payment;
    }
}
