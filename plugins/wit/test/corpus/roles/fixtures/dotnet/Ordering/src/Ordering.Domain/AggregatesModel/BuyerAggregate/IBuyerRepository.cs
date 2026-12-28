namespace Ordering.Domain.AggregatesModel.BuyerAggregate;

using Ordering.Domain.SeedWork;

public interface IBuyerRepository : IRepository<Buyer>
{
    Buyer Add(Buyer buyer);

    Task<Buyer> FindAsync(string buyerIdentityGuid);
}
