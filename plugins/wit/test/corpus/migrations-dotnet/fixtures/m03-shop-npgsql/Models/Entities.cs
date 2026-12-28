namespace Shop.Infrastructure.Models;

public class category
{
    public int id { get; set; }
    public string slug { get; set; }
    public int? parent_id { get; set; }
}

public class change_log
{
    public long id { get; set; }
    public string entity { get; set; }
    public long entity_id { get; set; }
    public DateTime changed_at { get; set; }
    public string? actor { get; set; }
}

public class customer
{
    public long id { get; set; }
    public string email { get; set; }
    public DateTime created_at { get; set; }
    public string? given_name { get; set; }
    public string? family_name { get; set; }
}

public class order
{
    public long id { get; set; }
    public long customer_id { get; set; }
    public DateTime placed_at { get; set; }
    public int status { get; set; }
}

public class order_line
{
    public long order_id { get; set; }
    public int line_no { get; set; }
    public long product_id { get; set; }
    public int quantity { get; set; }
    public decimal unit_price { get; set; }
}

public class product
{
    public long id { get; set; }
    public string sku { get; set; }
    public string name { get; set; }
    public decimal price { get; set; }
    public bool is_active { get; set; }
    public int? category_id { get; set; }
}
