using Microsoft.EntityFrameworkCore;
using Ordering.Domain.AggregatesModel.BuyerAggregate;
using Ordering.Domain.SeedWork;

namespace Ordering.Infrastructure.Repositories;

public class BuyerRepository : IBuyerRepository
{
    private readonly OrderingContext _context;

    public IUnitOfWork UnitOfWork => _context;

    public BuyerRepository(OrderingContext context) => _context = context;

    public Buyer Add(Buyer buyer) => buyer.IsTransient() ? _context.Buyers.Add(buyer).Entity : buyer;

    public async Task<Buyer> FindAsync(string identity) =>
        await _context.Buyers.Include(b => b.PaymentMethods).Where(b => b.IdentityGuid == identity).SingleOrDefaultAsync();
}
