namespace Ordering.Domain.AggregatesModel.BuyerAggregate;

using Ordering.Domain.SeedWork;

public class PaymentMethod : Entity
{
    private string _alias;
    private string _cardNumber;
    private DateTime _expiration;
}

public sealed class CardType : Enumeration
{
    public static CardType Visa = new(1, nameof(Visa));

    public CardType(int id, string name) : base(id, name) { }
}
