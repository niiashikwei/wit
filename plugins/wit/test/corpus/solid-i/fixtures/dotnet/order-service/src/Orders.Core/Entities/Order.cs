namespace Orders.Core.Entities;

public class Order
{
    public int Id { get; set; }
    public string CustomerId { get; set; } = "";
    public decimal Total { get; set; }
    public DateTime CreatedUtc { get; set; }
}
