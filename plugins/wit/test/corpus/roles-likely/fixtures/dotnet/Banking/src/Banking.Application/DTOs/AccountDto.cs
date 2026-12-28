namespace Banking.Application.DTOs;

public record AccountDto(Guid Id, string Iban, decimal Balance);
