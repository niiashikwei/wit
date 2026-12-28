using Microsoft.Azure.Cosmos.Table;

namespace Storage;

public class OrderRow : TableEntity
{
    public string Status { get; set; } = "";
}
