namespace Billing.Infrastructure.Models;

public class Account
{
    public Guid Id { get; set; }
    public string Name { get; set; }
    public string Currency { get; set; }
    public DateTime? ClosedOn { get; set; }
}

public class CreditNote
{
    public long Id { get; set; }
    public Guid AccountId { get; set; }
    public int InvoiceNumber { get; set; }
    public string? Reason { get; set; }
}

public class Invoice
{
    public Guid AccountId { get; set; }
    public int Number { get; set; }
    public DateTime IssuedOn { get; set; }
    public DateTime DueOn { get; set; }
    public decimal TotalAmount { get; set; }
}

public class Payment
{
    public long Id { get; set; }
    public Guid AccountId { get; set; }
    public int? InvoiceNumber { get; set; }
    public DateTime BookedOn { get; set; }
    public decimal Amount { get; set; }
}
