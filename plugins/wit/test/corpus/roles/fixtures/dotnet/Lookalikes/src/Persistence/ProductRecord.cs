using System.ComponentModel.DataAnnotations.Schema;
using Microsoft.EntityFrameworkCore;

namespace Persistence;

[Table("products")]
public class ProductRecord
{
    public int Id { get; set; }
    public Dimensions Size { get; set; } = new();
}

[Owned]
public class Dimensions
{
    public decimal Width { get; set; }
}
