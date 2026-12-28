namespace Ordering.Domain.AggregatesModel.OrderAggregate;

using Ordering.Domain.SeedWork;

public class Address : ValueObject
{
    public String Street { get; private set; }
    public String City { get; private set; }

    protected override IEnumerable<object> GetEqualityComponents()
    {
        yield return Street;
        yield return City;
    }
}
