using Banking.Application.Interfaces;
using Banking.Domain.Repositories;
using Banking.Domain.Services;
using Banking.Domain.ValueObjects;

namespace Banking.Application.Services;

public class TransferService : ITransferService
{
    private readonly IAccountRepository _accounts;
    private readonly TransferDomainService _transfers;

    public TransferService(IAccountRepository accounts, TransferDomainService transfers)
    {
        _accounts = accounts;
        _transfers = transfers;
    }

    public async Task<Guid> TransferAsync(Guid from, Guid to, decimal amount, string currency, CancellationToken ct = default)
    {
        var a = await _accounts.GetAsync(new AccountId(from), ct) ?? throw new KeyNotFoundException();
        var b = await _accounts.GetAsync(new AccountId(to), ct) ?? throw new KeyNotFoundException();
        var t = _transfers.Execute(a, b, new Money(amount, currency));
        await _accounts.SaveAsync(a, ct);
        await _accounts.SaveAsync(b, ct);
        return t.Id.Value;
    }
}
