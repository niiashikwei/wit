using Ordering.Domain.AggregatesModel.OrderAggregate;
using Xunit;

namespace Ordering.UnitTests.Domain;

public class OrderAggregateTest
{
    [Fact]
    public void Invalid_number_of_units()
    {
        Assert.ThrowsAny<Exception>(() => new OrderItem(1, "p", 10m, -1));
    }
}
