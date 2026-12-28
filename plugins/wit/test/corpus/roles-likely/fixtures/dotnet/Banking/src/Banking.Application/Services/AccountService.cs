using Banking.Application.DTOs;
using Banking.Domain.Entities;
using Banking.Domain.Repositories;
using Banking.Domain.ValueObjects;

namespace Banking.Application.Services;

public class AccountService
{
    private readonly IAccountRepository _accounts;

    public AccountService(IAccountRepository accounts) => _accounts = accounts;

    public async Task<AccountDto> OpenAsync(string iban, Guid owner, string currency)
    {
        var account = new Account(AccountId.New(), new Iban(iban), new CustomerId(owner), currency);
        await _accounts.SaveAsync(account);
        return new AccountDto(account.Id.Value, iban, 0m);
    }
}
