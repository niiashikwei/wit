namespace Warehouse.Data.Models;

public class Bin
{
    public int Id { get; set; }
    public string Code { get; set; }
    public string? Aisle { get; set; }
    public int Capacity { get; set; }
    public int Reserved { get; set; }
}

public class StockMovement
{
    public long Id { get; set; }
    public int BinId { get; set; }
    public string Sku { get; set; }
    public int Delta { get; set; }
    public DateTimeOffset At { get; set; }
    public string? Reason { get; set; }
}
