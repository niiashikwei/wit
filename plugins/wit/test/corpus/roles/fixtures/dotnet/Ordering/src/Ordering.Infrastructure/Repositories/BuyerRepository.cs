namespace Ordering.Infrastructure.Repositories;

using Ordering.Domain.AggregatesModel.BuyerAggregate;

public class BuyerRepository(OrderingContext context) : IBuyerRepository
{
    public IUnitOfWork UnitOfWork => context;

    public Buyer Add(Buyer buyer) => context.Buyers.Add(buyer).Entity;

    public Task<Buyer> FindAsync(string id) => context.Buyers.SingleOrDefaultAsync(b => b.IdentityGuid == id);
}
