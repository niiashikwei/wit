using Banking.Application.DTOs;

namespace Banking.Application.Interfaces;

public interface ITransferService
{
    Task<Guid> TransferAsync(Guid from, Guid to, decimal amount, string currency, CancellationToken ct = default);
}
