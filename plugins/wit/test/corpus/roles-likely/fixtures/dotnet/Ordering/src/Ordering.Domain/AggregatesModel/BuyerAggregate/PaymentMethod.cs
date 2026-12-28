using Ordering.Domain.SeedWork;

namespace Ordering.Domain.AggregatesModel.BuyerAggregate;

public class PaymentMethod : Entity
{
    private readonly string _alias;
    private readonly string _cardNumber;
    private readonly int _cardTypeId;

    public PaymentMethod(int cardTypeId, string alias, string cardNumber)
    {
        _cardTypeId = cardTypeId;
        _alias = alias;
        _cardNumber = cardNumber;
    }

    public bool IsEqualTo(int cardTypeId, string cardNumber) => _cardTypeId == cardTypeId && _cardNumber == cardNumber;
}
