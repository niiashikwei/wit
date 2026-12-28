using Banking.Domain.ValueObjects;

namespace Banking.Domain.Entities;

public class Customer
{
    public CustomerId Id { get; }
    public string FullName { get; private set; }
    public bool Verified { get; private set; }

    public Customer(CustomerId id, string fullName)
    {
        Id = id;
        FullName = fullName;
    }

    public void MarkVerified() => Verified = true;
}
